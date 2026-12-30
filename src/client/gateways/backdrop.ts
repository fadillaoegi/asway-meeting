import { t } from "@/client/i18n";

/** Gambar atau video yang mengisi latar. */
export interface Backdrop {
  url: string;
  source: ImageBitmap | HTMLVideoElement;
  width: number;
  height: number;
  release(): void;
}

async function openVideo(url: string, blob: Blob): Promise<Backdrop> {
  const address = URL.createObjectURL(blob);
  const video = document.createElement("video");
  const release = () => {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(address);
  };
  // Selalu tanpa suara dan berulang, seperti di Zoom.
  Object.assign(video, { muted: true, loop: true, playsInline: true, src: address });
  try {
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = reject;
    });
    await video.play();
  } catch (error) {
    release();
    throw error;
  }
  return { url, source: video, width: video.videoWidth, height: video.videoHeight, release };
}

/** Dimuat seluruhnya di depan, sehingga videonya berulang tanpa mengunduh lagi. */
export async function openBackdrop(url: string): Promise<Backdrop> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const blob = await response.blob();
    if (blob.type.startsWith("video/")) return await openVideo(url, blob);
    const image = await createImageBitmap(blob);
    return { url, source: image, width: image.width, height: image.height, release: () => image.close() };
  } catch {
    throw new Error(t("Latar ini tidak bisa dibuka. Pilih latar lain."));
  }
}
