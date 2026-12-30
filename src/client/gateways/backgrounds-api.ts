import { MAX_BACKGROUND_IMAGE_BYTES, MAX_BACKGROUND_VIDEO_BYTES, type UploadedBackground } from "@/contracts";
import { t, translate } from "@/client/i18n";
import type { UploadedBackdrop } from "@/client/preferences";
import { ApiError, call } from "./meetings-api";

const MAX_WIDTH = 1920;
const MAX_HEIGHT = 1080;
const POSTER = { width: 192, height: 108 };

export const backgroundUrl = (id: string) => `/api/backgrounds/${id}`;

function assertSize(file: Blob, limit: number) {
  if (file.size > limit) throw new Error(translate(`Ukuran file maksimal ${limit / 1024 / 1024} MB.`));
}

/** Diperkecil sampai cukup untuk video, sekaligus membuang data lokasi dari foto. */
async function shrink(file: File): Promise<Blob> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error(t("Gambar ini tidak bisa dibuka. Pakai JPG, PNG, atau WebP."));
  }
  const scale = Math.min(1, Math.max(MAX_WIDTH / image.width, MAX_HEIGHT / image.height));
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
  assertSize(jpeg, MAX_BACKGROUND_IMAGE_BYTES);
  return jpeg;
}

/** Memastikan videonya bisa diputar di browser ini, lalu mengambil cuplikan kecil untuk daftar latar. */
async function posterOf(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  try {
    Object.assign(video, { muted: true, playsInline: true, preload: "auto", src: url });
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error(t("Video ini tidak bisa dibuka. Pakai MP4, MOV, atau WebM.")));
    });
    const { videoWidth: width, videoHeight: height } = video;
    // File yang hanya berisi suara juga terbaca sebagai video.
    if (!width) throw new Error(t("Video ini tidak bisa dibuka. Pakai MP4, MOV, atau WebM."));
    if (Math.max(width, height) > MAX_WIDTH) throw new Error(t("Resolusi video maksimal 1080p."));
    const canvas = document.createElement("canvas");
    Object.assign(canvas, POSTER);
    const scale = Math.max(POSTER.width / width, POSTER.height / height);
    const [w, h] = [width * scale, height * scale];
    canvas.getContext("2d")!.drawImage(video, (POSTER.width - w) / 2, (POSTER.height - h) / 2, w, h);
    return canvas.toDataURL("image/jpeg", 0.7);
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function uploadBackground(file: File): Promise<UploadedBackdrop> {
  const isVideo = file.type.startsWith("video/");
  if (isVideo) assertSize(file, MAX_BACKGROUND_VIDEO_BYTES);
  const poster = isVideo ? await posterOf(file) : null;
  const body = isVideo ? file : await shrink(file);
  const { id } = await call<UploadedBackground>("/api/backgrounds", { method: "POST", body });
  return { id, poster };
}

export async function deleteBackground(id: string): Promise<void> {
  try {
    await call(backgroundUrl(id), { method: "DELETE" });
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "not_found")) throw error;
  }
}
