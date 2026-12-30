import {
  BackgroundTransformer,
  ProcessorWrapper,
  supportsBackgroundProcessors,
  VideoTransformer,
} from "@livekit/track-processors";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { type AvatarKind, drawAvatar, easePose, IDLE_POSE } from "@/client/avatars";
import type { VideoEffects } from "@/client/preferences";
import { type Backdrop, openBackdrop } from "./backdrop";
import { BackdropCompositor } from "./backdrop-compositor";
import { detectScreenColor, parseColor, type Rgb } from "./chroma-key";
import { poseFrom } from "./face-pose";
import { FILTER_CSS, sameEffects, usesScreen } from "./video-effects";
import { createFaceReader, createVideoSegmenter } from "./vision";

const BLUR_RADIUS = 12;
/** Wajah dibaca paling sering sekian milidetik sekali; di antaranya avatar bergerak halus menuju pose terakhir. */
const FACE_INTERVAL_MS = 50;

type Output = Pick<TransformStreamDefaultController<VideoFrame>, "enqueue">;

function sized(canvas: OffscreenCanvas, width: number, height: number) {
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  return canvas.getContext("2d")!;
}

/** Green screen bisa bergeser atau berubah terang, jadi warnanya dibaca ulang sesekali. */
const SCREEN_CHECK_MS = 2000;
const SAMPLE = { width: 64, height: 36 };

/**
 * Satu tahap untuk latar, avatar, dan filter. Efek baru disiapkan dulu sampai siap, dan selama itu
 * efek lama tetap tampil. Blur memakai penyusun milik LiveKit; gambar dan video memakai
 * `BackdropCompositor`, yang juga mengenal green screen.
 */
class EffectTransformer extends BackgroundTransformer {
  /** Yang sedang tampil; null sebelum siap. */
  private shown: VideoEffects | null = null;
  private latest: VideoEffects;
  private backdrop: Backdrop | null = null;
  private compositor: BackdropCompositor | null = null;
  private screenColor: Rgb | null = null;
  private screenCheckedAt = 0;
  private reader: FaceLandmarker | null = null;
  private pose = IDLE_POSE;
  private target = IDLE_POSE;
  private lastRead = 0;
  // Kanvas bawaan sudah dipakai WebGL, sehingga tidak bisa memberi konteks 2D.
  private readonly avatarSurface = new OffscreenCanvas(1, 1);
  private readonly filterSurface = new OffscreenCanvas(1, 1);
  private readonly sample = new OffscreenCanvas(SAMPLE.width, SAMPLE.height).getContext("2d", {
    willReadFrequently: true,
  })!;

  constructor(effects: VideoEffects) {
    super({});
    this.latest = effects;
  }

  get effects() {
    return this.latest;
  }

  /** Green screen diminta, tetapi layarnya tidak ditemukan; orangnya dipotong seperti biasa. */
  get screenMissing() {
    const { shown } = this;
    return !!shown && !shown.avatar && usesScreen(shown) && shown.greenScreen === "auto" && !this.screenColor;
  }

  async init(options: Parameters<BackgroundTransformer["init"]>[0]) {
    // Melewati init bawaan, yang selalu memuat model walau hanya filter yang dipakai.
    await VideoTransformer.prototype.init.call(this, options);
    // Bawaannya mengirim satu gambar kamera asli dulu, supaya terasa cepat.
    this.isFirstFrame = false;
    // Penyusun bawaan hanya dipakai untuk blur, jadi tidak pernah dibiarkan tanpa latar.
    this.options = { ...this.options, blurRadius: BLUR_RADIUS };
    this.gl?.setBlurRadius(BLUR_RADIUS);
    this.compositor = new BackdropCompositor(this.canvas!);
    this.shown = null;
    const wanted = this.latest;
    await this.show(wanted, true).catch(() =>
      // Latarnya tidak bisa dimuat; lebih baik blur daripada memperlihatkan ruangan asli.
      this.show({ ...wanted, background: { kind: "blur" } }, true),
    );
  }

  async show(effects: VideoEffects, force = false) {
    if (!force && sameEffects(effects, this.latest)) return;
    const previous = this.latest;
    this.latest = effects;
    let backdrop: Backdrop | null;
    try {
      backdrop = await this.prepare(effects);
    } catch (error) {
      if (this.latest === effects) this.latest = this.shown ?? previous;
      throw error;
    }
    const old = this.backdrop;
    // Selama dimuat, orangnya sudah memilih yang lain atau mematikan efeknya.
    if (this.latest !== effects || !this.compositor) {
      if (backdrop !== old) backdrop?.release();
      return;
    }
    if (effects.greenScreen !== this.shown?.greenScreen) {
      this.screenColor = null;
      this.screenCheckedAt = 0;
    }
    this.backdrop = backdrop;
    this.shown = effects;
    if (old !== backdrop) old?.release();
  }

  private async prepare({ background, avatar }: VideoEffects): Promise<Backdrop | null> {
    if (avatar) this.reader ??= await createFaceReader();
    else if (background.kind !== "none" && this.canvas) {
      this.imageSegmenter ??= await createVideoSegmenter(this.canvas);
    }
    if (background.kind !== "image") return null;
    return this.backdrop?.url === background.url ? this.backdrop : openBackdrop(background.url);
  }

  async transform(frame: VideoFrame, controller: TransformStreamDefaultController<VideoFrame>) {
    const { shown, backdrop } = this;
    // Selama belum siap atau sedang ditutup tidak ada yang dikirim, daripada mengirim gambar asli.
    if (!shown || this.isDisabled) return frame.close();
    // Browser menjeda video yang tidak terlihat, misalnya setelah laptop tidur.
    if (backdrop?.source instanceof HTMLVideoElement && backdrop.source.paused) {
      backdrop.source.play().catch(() => undefined);
    }
    const { background, filter, avatar } = shown;
    const output: Output = filter
      ? { enqueue: (result) => controller.enqueue(this.filtered(result!, FILTER_CSS[filter])) }
      : controller;
    if (avatar) this.drawAvatar(frame, avatar, output);
    else if (backdrop) this.drawBackdrop(frame, backdrop, shown, output);
    else if (background.kind === "none") output.enqueue(frame);
    else await super.transform(frame, output as TransformStreamDefaultController<VideoFrame>);
  }

  private drawBackdrop(frame: VideoFrame, backdrop: Backdrop, effects: VideoEffects, output: Output) {
    try {
      const canvas = this.canvas!;
      const { displayWidth: width, displayHeight: height, timestamp } = frame;
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      const key = this.findScreen(frame, effects.greenScreen);
      let drawn = false;
      if (key) {
        this.compositor!.draw(frame, backdrop, { key });
        drawn = true;
      } else {
        this.imageSegmenter!.segmentForVideo(frame, performance.now(), (result) => {
          const mask = result.confidenceMasks?.[0];
          if (mask) {
            this.compositor!.draw(frame, backdrop, { mask: mask.getAsWebGLTexture() });
            drawn = true;
          }
          result.close();
        });
      }
      if (drawn) output.enqueue(new VideoFrame(canvas, { timestamp }));
    } finally {
      frame.close();
    }
  }

  private findScreen(frame: VideoFrame, wanted: VideoEffects["greenScreen"]): Rgb | null {
    if (wanted !== "auto") return wanted ? parseColor(wanted) : null;
    const now = performance.now();
    if (!this.screenCheckedAt || now - this.screenCheckedAt > SCREEN_CHECK_MS) {
      this.screenCheckedAt = now;
      const { width, height } = SAMPLE;
      this.sample.drawImage(frame, 0, 0, width, height);
      this.screenColor = detectScreenColor(this.sample.getImageData(0, 0, width, height).data, width, height);
    }
    return this.screenColor;
  }

  private filtered(frame: VideoFrame, css: string) {
    const { displayWidth: width, displayHeight: height, timestamp } = frame;
    const context = sized(this.filterSurface, width, height);
    context.filter = css;
    context.drawImage(frame, 0, 0, width, height);
    frame.close();
    return new VideoFrame(this.filterSurface, { timestamp });
  }

  /** Yang dikirim selalu gambar avatar. Gambar kamera hanya dibaca di sini dan tidak pernah diteruskan. */
  private drawAvatar(frame: VideoFrame, avatar: AvatarKind, output: Output) {
    try {
      const { displayWidth: width, displayHeight: height, timestamp } = frame;
      const now = performance.now();
      if (now - this.lastRead >= FACE_INTERVAL_MS) {
        this.lastRead = now;
        // Tanpa wajah di depan kamera, avatar kembali diam di tengah.
        this.target = poseFrom(this.reader!.detectForVideo(frame, now), width / height) ?? IDLE_POSE;
      }
      this.pose = easePose(this.pose, this.target, 0.45);
      drawAvatar(sized(this.avatarSurface, width, height), avatar, this.pose, width, height, this.backdrop);
      output.enqueue(new VideoFrame(this.avatarSurface, { timestamp }));
    } finally {
      frame.close();
    }
  }

  async destroy(options?: Parameters<BackgroundTransformer["destroy"]>[0]) {
    this.isDisabled = true;
    this.reader?.close();
    this.reader = null;
    this.compositor = null;
    await super.destroy(options);
    // Kamera yang hanya dimatikan sebentar memakai latar yang sama lagi.
    if (options?.willProcessorRestart) return;
    this.backdrop?.release();
    this.backdrop = null;
  }
}

export class EffectProcessor extends ProcessorWrapper<Record<string, unknown>, EffectTransformer> {
  get effects() {
    return this.transformer.effects;
  }

  get screenMissing() {
    return this.transformer.screenMissing;
  }

  show(effects: VideoEffects) {
    return this.transformer.show(effects);
  }
}

/** null bila browser tidak sanggup. */
export function createEffectProcessor(effects: VideoEffects): EffectProcessor | null {
  if (!supportsBackgroundProcessors()) return null;
  return new EffectProcessor(new EffectTransformer(effects), "asway-effects");
}
