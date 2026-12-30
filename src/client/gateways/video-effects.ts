import type { LocalVideoTrack } from "livekit-client";
import { t } from "@/client/i18n";
import type { VideoEffects, VideoFilter } from "@/client/preferences";
import type { EffectProcessor } from "./effect-processor";

export const FILTER_CSS: Record<VideoFilter, string> = {
  mono: "grayscale(1) contrast(1.05)",
  sepia: "sepia(0.7)",
  warm: "sepia(0.25) saturate(1.3) hue-rotate(-8deg)",
  cool: "saturate(1.1) hue-rotate(12deg) brightness(1.03)",
  vivid: "saturate(1.6) contrast(1.1)",
  bright: "brightness(1.18) contrast(1.02)",
};

export const pickEffects = ({ background, filter, avatar, greenScreen }: VideoEffects): VideoEffects => ({
  background,
  filter,
  avatar,
  greenScreen,
});

export const sameEffects = (a: VideoEffects, b: VideoEffects) =>
  a.background === b.background &&
  a.filter === b.filter &&
  a.avatar === b.avatar &&
  a.greenScreen === b.greenScreen;

/** Green screen hanya berarti bila ada gambar atau video penggantinya. */
export const usesScreen = ({ background, greenScreen }: VideoEffects) =>
  background.kind === "image" && greenScreen !== null;

const hasEffects = ({ background, filter, avatar }: VideoEffects) =>
  background.kind !== "none" || filter !== null || avatar !== null;

/** Efek dipasang sebelum video dikirim, sehingga gambar asli tidak pernah bocor. */
export async function createVideoProcessor(effects: VideoEffects): Promise<EffectProcessor | undefined> {
  if (!hasEffects(effects)) return undefined;
  // Mesinnya cukup besar; dimuat hanya saat dipakai.
  const { createEffectProcessor } = await import("./effect-processor");
  const processor = createEffectProcessor(pickEffects(effects));
  if (!processor) throw new Error(t("Browser ini belum mendukung efek video."));
  return processor;
}

export const processorOn = (track: LocalVideoTrack | undefined) =>
  track?.getProcessor() as EffectProcessor | undefined;

/**
 * Mengganti efek pada kamera yang sedang menyala. Prosesornya dipakai terus, karena LiveKit
 * mengirim gambar kamera asli sesaat setiap kali prosesor ditukar.
 */
export async function applyEffects(track: LocalVideoTrack, effects: VideoEffects) {
  const current = processorOn(track);
  if (!hasEffects(effects)) return current && track.stopProcessor();
  if (current) return current.show(pickEffects(effects));
  await track.setProcessor((await createVideoProcessor(effects))!);
}
