import type { Backdrop } from "./backdrop";
import type { Rgb } from "./chroma-key";

const VERTEX = `#version 300 es
  out vec2 uv;
  void main() {
    // Satu segitiga yang menutupi seluruh gambar.
    vec2 corner = vec2(gl_VertexID == 1 ? 4.0 : 0.0, gl_VertexID == 2 ? 4.0 : 0.0);
    uv = vec2(corner.x, 2.0 - corner.y) * 0.5;
    gl_Position = vec4(corner - 1.0, 0.0, 1.0);
  }`;

const FRAGMENT = `#version 300 es
  precision highp float;
  in vec2 uv;
  uniform sampler2D frame;
  uniform sampler2D backdrop;
  uniform sampler2D mask;
  uniform vec2 pixel;
  uniform vec2 cover;
  uniform bool keyed;
  uniform vec3 key;
  out vec4 color;

  // x = terang, yz = warna.
  vec3 split(vec3 rgb) {
    return vec3(
      dot(rgb, vec3(0.299, 0.587, 0.114)),
      dot(rgb, vec3(-0.169, -0.331, 0.5)),
      dot(rgb, vec3(0.5, -0.419, -0.081)));
  }

  // 0 = sama dengan warna layar, 1 atau lebih = sangat berbeda.
  float difference(vec3 rgb, vec3 screen) {
    vec3 here = split(rgb);
    float strength = length(screen.yz);
    float colorful = smoothstep(0.05, 0.15, strength);
    // Bayangan di layar tetap dianggap layar: warnanya dikuatkan sebanding dengan gelapnya.
    float shade = mix(1.0, clamp(screen.x / max(here.x, 0.001), 1.0, 2.5), colorful);
    vec2 tint = here.yz * shade - screen.yz;
    // Layar abu-abu atau putih hanya bisa dibedakan dari terangnya.
    float light = (here.x - screen.x) * (1.0 - colorful);
    return length(vec3(light, tint)) / max(strength, 0.12);
  }

  void main() {
    vec3 person = texture(frame, uv).rgb;
    float alpha;
    if (keyed) {
      vec3 screen = split(key);
      float apart = difference(person, screen) * 2.0;
      for (int i = 0; i < 4; i++) {
        vec2 side = vec2(i < 2 ? float(i * 2 - 1) : 0.0, i < 2 ? 0.0 : float(i * 2 - 5));
        apart += difference(texture(frame, uv + side * pixel).rgb, screen);
      }
      apart /= 6.0;
      alpha = smoothstep(0.4, 0.65, apart);
      // Pantulan warna layar di tepi rambut dan bahu dihilangkan.
      vec3 here = split(person);
      float spill = max(dot(here.yz, screen.yz), 0.0) / max(dot(screen.yz, screen.yz), 0.01);
      here.yz -= screen.yz * spill * (1.0 - smoothstep(0.7, 1.1, apart));
      person = here.x + vec3(1.402 * here.z, -0.344 * here.y - 0.714 * here.z, 1.772 * here.y);
    } else {
      // Topengnya beresolusi rendah; dihaluskan supaya tepinya tidak bertangga.
      float sum = 0.0;
      for (int y = -2; y <= 2; y++)
        for (int x = -2; x <= 2; x++) sum += texture(mask, uv + vec2(x, y) * pixel * 2.0).r;
      alpha = sum / 25.0;
    }
    color = vec4(mix(texture(backdrop, (uv - 0.5) * cover + 0.5).rgb, clamp(person, 0.0, 1.0), alpha), 1.0);
  }`;

/** Batas perbesaran supaya latar memenuhi gambar tanpa berubah bentuk. */
export function coverScale(width: number, height: number, sourceWidth: number, sourceHeight: number) {
  const ratio = width / height / (sourceWidth / sourceHeight);
  return ratio > 1 ? [1, 1 / ratio] : [ratio, 1];
}

/**
 * Menaruh orang di depan gambar atau video. Memakai kanvas dan konteks yang sama dengan pencari
 * orang, karena topengnya berupa tekstur di sana. Keadaan yang dipakai bersama selalu dikembalikan.
 */
export class BackdropCompositor {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly frame: WebGLTexture;
  private readonly backdrop: WebGLTexture;
  private readonly vertices: WebGLVertexArrayObject;
  private uploaded: { source: Backdrop["source"]; time: number } | null = null;

  constructor(canvas: OffscreenCanvas | HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2") as WebGL2RenderingContext | null;
    if (!gl) throw new Error("WebGL tidak tersedia.");
    this.gl = gl;
    this.program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error(`Penyusun latar gagal dibuat: ${gl.getProgramInfoLog(this.program)}`);
    }
    this.frame = this.texture();
    this.backdrop = this.texture();
    this.vertices = gl.createVertexArray();
  }

  /** `person` adalah topeng pencari orang, atau warna green screen. */
  draw(frame: VideoFrame, backdrop: Backdrop, person: { mask: WebGLTexture } | { key: Rgb }) {
    const { gl, program } = this;
    const { displayWidth: width, displayHeight: height } = frame;
    const at = (name: string) => gl.getUniformLocation(program, name);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.useProgram(program);
    gl.bindVertexArray(this.vertices);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, "mask" in person ? person.mask : null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.backdrop);
    this.uploadBackdrop(backdrop.source);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frame);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);

    gl.uniform1i(at("frame"), 0);
    gl.uniform1i(at("backdrop"), 1);
    gl.uniform1i(at("mask"), 2);
    gl.uniform2f(at("pixel"), 1 / width, 1 / height);
    gl.uniform2fv(at("cover"), coverScale(width, height, backdrop.width, backdrop.height));
    gl.uniform1i(at("keyed"), "key" in person ? 1 : 0);
    if ("key" in person) gl.uniform3fv(at("key"), person.key);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  /** Gambar cukup sekali; video setiap kali gambarnya maju. */
  private uploadBackdrop(source: Backdrop["source"]) {
    const { gl } = this;
    const time = source instanceof HTMLVideoElement ? source.currentTime : 0;
    if (this.uploaded?.source === source && this.uploaded.time === time) return;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.uploaded = { source, time };
  }

  private texture() {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ]) {
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
    return texture;
  }
}
