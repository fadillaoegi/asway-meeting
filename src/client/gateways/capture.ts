import type { ShareKind } from "@/contracts";
import { t } from "@/client/i18n";
import type { Preferences } from "@/client/preferences";

export function audioConstraints(p: Preferences) {
  const processing = !p.originalSound;
  return {
    deviceId: p.micId || undefined,
    echoCancellation: processing,
    autoGainControl: processing,
    noiseSuppression: processing && p.noiseSuppression,
    ...(p.originalSound ? { channelCount: 2 } : {}),
  };
}

export function videoResolution(p: Preferences) {
  return p.hd ? { width: 1280, height: 720, frameRate: 30 } : { width: 640, height: 360, frameRate: 30 };
}

export interface ShareOptions {
  sound: boolean;
  optimizeForVideo: boolean;
}

/** Sumber yang sudah diambil dari browser dan siap dipublikasikan. */
export interface CapturedShare {
  kind: ShareKind;
  video: MediaStreamTrack | null;
  audio: MediaStreamTrack | null;
  /** Hanya untuk berbagi file video: pemutar yang dikendalikan sharer. */
  player: HTMLVideoElement | null;
  release(): void;
}

function captured(
  kind: ShareKind,
  stream: MediaStream,
  extra: Partial<Pick<CapturedShare, "player">> & { onRelease?: () => void } = {},
): CapturedShare {
  return {
    kind,
    video: stream.getVideoTracks()[0] ?? null,
    audio: stream.getAudioTracks()[0] ?? null,
    player: extra.player ?? null,
    release: () => {
      for (const track of stream.getTracks()) track.stop();
      extra.onRelease?.();
    },
  };
}

export async function captureScreen(options: ShareOptions): Promise<CapturedShare> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: options.optimizeForVideo ? 30 : 15 },
    audio: options.sound,
  });
  return captured("screen", stream);
}

export async function captureAudioOnly(): Promise<CapturedShare> {
  // Browser mewajibkan video saat memilih sumber; gambarnya langsung dibuang.
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  if (stream.getAudioTracks().length === 0) {
    for (const track of stream.getTracks()) track.stop();
    throw new Error(t('Tidak ada audio. Pilih tab lalu aktifkan "Bagikan juga audio tab".'));
  }
  const video = stream.getVideoTracks()[0];
  const share = captured("audio", stream, { onRelease: () => video.stop() });
  return { ...share, video: null };
}

export async function captureCamera(deviceId: string): Promise<CapturedShare> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  return captured("camera", stream);
}

export async function captureVideoFile(file: File): Promise<CapturedShare> {
  const player = document.createElement("video") as HTMLVideoElement & {
    captureStream?: () => MediaStream;
  };
  if (!player.captureStream) throw new Error(t("Browser ini belum mendukung berbagi file video."));
  const url = URL.createObjectURL(file);
  player.src = url;
  player.playsInline = true;
  try {
    await player.play();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(t("File video ini tidak bisa diputar oleh browser."));
  }
  return captured("video", player.captureStream(), {
    player,
    onRelease: () => {
      player.pause();
      player.removeAttribute("src");
      URL.revokeObjectURL(url);
    },
  });
}

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const supportsRegionShare = () =>
  "MediaStreamTrackProcessor" in window && "MediaStreamTrackGenerator" in window;

const even = (value: number) => Math.max(2, Math.floor(value / 2) * 2);

/** Memotong gambar per frame. Memakai stream, bukan timer, agar tetap jalan saat tab tersembunyi. */
export function cropShare(source: CapturedShare, region: Region): CapturedShare {
  const input = source.video!;
  const generator = new MediaStreamTrackGenerator({ kind: "video" });
  const crop = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      const { width, height } = frame.visibleRect ?? { width: frame.codedWidth, height: frame.codedHeight };
      const w = Math.min(even(region.width * width), even(width));
      const h = Math.min(even(region.height * height), even(height));
      const visibleRect = {
        x: Math.min(even(region.x * width + 2) - 2, width - w),
        y: Math.min(even(region.y * height + 2) - 2, height - h),
        width: w,
        height: h,
      };
      controller.enqueue(
        new VideoFrame(frame, { visibleRect, displayWidth: w, displayHeight: h }),
      );
      frame.close();
    },
  });
  void new MediaStreamTrackProcessor({ track: input as MediaStreamVideoTrack }).readable
    .pipeThrough(crop)
    .pipeTo(generator.writable)
    .catch(() => undefined);
  input.addEventListener("ended", () => {
    generator.stop();
    generator.dispatchEvent(new Event("ended"));
  });
  return {
    ...source,
    kind: "region",
    video: generator,
    release: () => {
      source.release();
      generator.stop();
    },
  };
}
