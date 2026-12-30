import type { MouseEvent } from "react";
import { formatColor } from "@/client/gateways/chroma-key";
import { t } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { cx } from "@/client/ui";
import { useCameraPreview } from "./use-camera-preview";

/** Lebar kotak kecil di sekitar titik yang diklik; dirata-rata agar bintik kamera tidak ikut terpilih. */
const PICK_SIZE = 8;

/** Warna gambar kamera di titik yang diklik, memperhitungkan cermin dan bagian yang terpotong. */
function colorAt(video: HTMLVideoElement, event: MouseEvent, mirror: boolean) {
  const box = video.getBoundingClientRect();
  const scale = Math.max(box.width / video.videoWidth, box.height / video.videoHeight);
  const fromCenter = (event.clientX - box.left - box.width / 2) * (mirror ? -1 : 1);
  const x = video.videoWidth / 2 + fromCenter / scale;
  const y = video.videoHeight / 2 + (event.clientY - box.top - box.height / 2) / scale;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(video, x - PICK_SIZE / 2, y - PICK_SIZE / 2, PICK_SIZE, PICK_SIZE, 0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return formatColor([r / 255, g / 255, b / 255]);
}

/** Dengan `onPick`, pratinjau menampilkan kamera asli dan menunggu satu klik untuk mengambil warnanya. */
export function CameraPreview({ onPick }: { onPick?(color: string): void }) {
  const mirror = usePreferences((s) => s.mirror);
  const { videoRef, ready, applying, error, screenMissing } = useCameraPreview(true, !!onPick);
  const canPick = onPick && ready && !applying;
  const note =
    error ||
    (applying && t("Menerapkan efek…")) ||
    (onPick && t("Klik warna layar di video Anda.")) ||
    (screenMissing && t("Layar hijau atau biru tidak ditemukan, jadi orangnya dipotong otomatis."));
  return (
    <div className="relative grid aspect-video shrink-0 place-items-center overflow-hidden rounded-xl bg-stage text-sm text-fog">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        data-testid="camera-preview"
        onClick={canPick ? (event) => onPick(colorAt(event.currentTarget, event, mirror)) : undefined}
        className={cx(
          "absolute inset-0 size-full object-cover",
          mirror && "-scale-x-100",
          canPick && "cursor-crosshair",
        )}
      />
      {!ready && <p className="px-6 text-center">{error || t("Menyalakan kamera…")}</p>}
      {ready && note && (
        <p
          role="status"
          className="pointer-events-none absolute bottom-2 max-w-[90%] rounded-lg bg-black/70 px-3 py-1.5 text-center text-xs text-white"
        >
          {note}
        </p>
      )}
    </div>
  );
}
