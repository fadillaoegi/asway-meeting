import { readFile } from "node:fs/promises";
import path from "node:path";
import { VISION_VERSION } from "@/contracts";

const DIRECTORY = path.join(process.cwd(), "node_modules/@mediapipe/tasks-vision/wasm");
const TYPES: Record<string, string> = {
  "vision_wasm_internal.js": "text/javascript",
  "vision_wasm_internal.wasm": "application/wasm",
  "vision_wasm_nosimd_internal.js": "text/javascript",
  "vision_wasm_nosimd_internal.wasm": "application/wasm",
};

/** Mesin MediaPipe dari node_modules, supaya browser tidak perlu mengambilnya dari CDN luar. */
export async function GET(_request: Request, { params }: RouteContext<"/vision/[version]/[file]">) {
  const { version, file } = await params;
  if (version !== VISION_VERSION || !Object.hasOwn(TYPES, file)) {
    return new Response("Tidak ditemukan", { status: 404 });
  }
  const bytes = await readFile(path.join(DIRECTORY, file));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": TYPES[file],
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
