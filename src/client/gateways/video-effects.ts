import type { Track, TrackProcessor } from "livekit-client";
import { drawAvatar, easePose, IDLE_POSE, type AvatarKind } from "@/client/avatars";
import { SEGMENTER_MODEL, VISION_WASM } from "./vision";
import type { VideoEffect, VideoFilter } from "@/client/preferences";

export const FILTER_CSS: Record<VideoFilter, string> = {
  mono: "grayscale(1) contrast(1.05)",
  sepia: "sepia(0.7)",
  warm: "sepia(0.25) saturate(1.3) hue-rotate(-8deg)",
  cool: "saturate(1.1) hue-rotate(12deg) brightness(1.03)",
  vivid: "saturate(1.6) contrast(1.1)",
  bright: "brightness(1.18) contrast(1.02)",
};

export const AVATAR_PROCESSOR = "asway-avatar";

/** Efek diterapkan sebelum video dikirim, sehingga latar asli tidak pernah bocor. */
export async function createVideoProcessor(
  effect: VideoEffect,
): Promise<TrackProcessor<Track.Kind.Video> | undefined> {
  if (effect.kind === "none") return undefined;
  // Model segmentasi cukup besar; dimuat hanya saat dipakai.
  const { BackgroundProcessor, ProcessorWrapper, VideoTransformer, supportsBackgroundProcessors } =
    await import("@livekit/track-processors");
  if (!supportsBackgroundProcessors()) {
    throw new Error("Browser ini belum mendukung efek video.");
  }
  const assetPaths = { tasksVisionFileSet: VISION_WASM, modelAssetPath: SEGMENTER_MODEL };
  if (effect.kind === "blur") {
    return BackgroundProcessor({ mode: "background-blur", blurRadius: 12, assetPaths });
  }
  if (effect.kind === "image") {
    return BackgroundProcessor({ mode: "virtual-background", imagePath: effect.url, assetPaths });
  }

  if (effect.kind === "avatar") return createAvatarProcessor(effect.avatar);

  const css = FILTER_CSS[effect.filter];
  class FilterTransformer extends VideoTransformer<Record<string, unknown>> {
    // Kanvas bawaan sudah dipakai WebGL, sehingga tidak bisa memberi konteks 2D.
    private readonly surface = new OffscreenCanvas(1, 1);

    async transform(frame: VideoFrame, controller: TransformStreamDefaultController<VideoFrame>) {
      const canvas = this.surface;
      const context = canvas.getContext("2d")!;
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth;
        canvas.height = frame.displayHeight;
      }
      context.filter = css;
      context.drawImage(frame, 0, 0, canvas.width, canvas.height);
      controller.enqueue(new VideoFrame(canvas, { timestamp: frame.timestamp }));
      frame.close();
    }
    async update() {}
  }
  return new ProcessorWrapper(new FilterTransformer(), "asway-filter");
}

/** Wajah dibaca paling sering sekian milidetik sekali; di antaranya avatar bergerak halus menuju pose terakhir. */
const FACE_INTERVAL_MS = 50;

/** Yang dikirim selalu gambar avatar. Gambar kamera hanya dibaca di sini dan tidak pernah diteruskan. */
async function createAvatarProcessor(kind: AvatarKind): Promise<TrackProcessor<Track.Kind.Video>> {
  const [{ ProcessorWrapper, VideoTransformer }, { createFaceReader }, { poseFrom }] = await Promise.all([
    import("@livekit/track-processors"),
    import("./vision"),
    import("./face-pose"),
  ]);
  const reader = await createFaceReader();

  class AvatarTransformer extends VideoTransformer<Record<string, unknown>> {
    private readonly surface = new OffscreenCanvas(1, 1);
    private pose = IDLE_POSE;
    private target = IDLE_POSE;
    private lastRead = 0;

    async transform(frame: VideoFrame, controller: TransformStreamDefaultController<VideoFrame>) {
      try {
        const { displayWidth: width, displayHeight: height, timestamp } = frame;
        const canvas = this.surface;
        if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
        const now = performance.now();
        if (now - this.lastRead >= FACE_INTERVAL_MS) {
          this.lastRead = now;
          // Tanpa wajah di depan kamera, avatar kembali diam di tengah.
          this.target = poseFrom(reader.detectForVideo(frame, now), width / height) ?? IDLE_POSE;
        }
        this.pose = easePose(this.pose, this.target, 0.45);
        drawAvatar(canvas.getContext("2d")!, kind, this.pose, width, height);
        controller.enqueue(new VideoFrame(canvas, { timestamp }));
      } finally {
        frame.close();
      }
    }
    async update() {}
    async destroy() {
      await super.destroy();
      reader.close();
    }
  }
  return new ProcessorWrapper(new AvatarTransformer(), AVATAR_PROCESSOR);
}
