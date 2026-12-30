"use client";

import { AppWindow, Camera, Crop, FileVideo, Presentation, Volume2 } from "lucide-react";
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  captureAudioOnly,
  captureCamera,
  type CapturedShare,
  captureScreen,
  captureVideoFile,
  cropShare,
  type Region,
  supportsRegionShare,
} from "@/client/gateways/capture";
import { useDevices } from "@/client/hooks";
import { t } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { Button, Modal, Toggle } from "@/client/ui";
import { useController, useMe, useView } from "./context";
import { errorText } from "./controller";

export function ShareDialog({ onClose }: { onClose(): void }) {
  const controller = useController();
  const me = useMe();
  const { participants, settings, breakout } = useView();
  const canShareToRooms = me.isPrivileged && (breakout.status === "open" || breakout.status === "closing");
  const camId = usePreferences((s) => s.camId);
  const { cams } = useDevices();
  const [sound, setSound] = useState(false);
  const [toRooms, setToRooms] = useState(false);
  const [optimizeForVideo, setOptimize] = useState(false);
  const [error, setError] = useState("");
  const [cropping, setCropping] = useState<CapturedShare | null>(null);

  const other = participants.find((p) => p.share && p.id !== me.id);
  const replaces = other && settings.shareMode === "single";

  async function begin(capture: Promise<CapturedShare>) {
    setError("");
    try {
      const captured = await capture;
      onClose();
      await controller.startShare(captured, { sound, optimizeForVideo }, canShareToRooms && toRooms);
    } catch (e) {
      // Membatalkan pemilih layar bukan kesalahan.
      if (!(e instanceof DOMException && e.name === "NotAllowedError")) setError(errorText(e));
    }
  }

  async function beginRegion() {
    try {
      setCropping(await captureScreen({ sound, optimizeForVideo }));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotAllowedError")) setError(errorText(e));
    }
  }

  if (cropping) {
    return (
      <RegionPicker
        source={cropping}
        onCancel={() => {
          cropping.release();
          setCropping(null);
        }}
        onPick={(region) => void begin(Promise.resolve(cropShare(cropping, region)))}
      />
    );
  }

  const otherCams = cams.filter((c) => c.deviceId !== camId);
  return (
    <Modal title="Share screen" onClose={onClose}>
      {replaces && (
        <p className="mb-4 rounded-lg bg-[#fff4d6] px-3 py-2 text-sm">
          {t("Ini akan menghentikan share {name}.", { name: other.name })}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Source icon={<AppWindow />} label={t("Layar, window, atau tab")} onClick={() => void begin(captureScreen({ sound, optimizeForVideo }))} />
        {supportsRegionShare() && (
          <Source icon={<Crop />} label={t("Sebagian layar")} onClick={() => void beginRegion()} />
        )}
        <Source
          icon={<Presentation />}
          label="Whiteboard"
          onClick={() => (onClose(), void controller.startWhiteboard())}
        />
        <Source icon={<Volume2 />} label={t("Suara komputer saja")} onClick={() => void begin(captureAudioOnly())} />
        <label className="cursor-pointer rounded-xl focus-within:outline-2 focus-within:outline-brand">
          <SourceFace icon={<FileVideo />} label={t("File video")} />
          <input
            type="file"
            accept="video/*"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void begin(captureVideoFile(file));
            }}
          />
        </label>
        {otherCams.map((device, index) => (
          <Source
            key={device.deviceId}
            icon={<Camera />}
            label={device.label || t("Kamera {number}", { number: index + 2 })}
            onClick={() => void begin(captureCamera(device.deviceId))}
          />
        ))}
      </div>
      <div className="mt-5 flex flex-col gap-3">
        <Toggle
          label={t("Sertakan suara")}
          hint={t("Dukungan suara tergantung browser; paling andal saat share tab di Chrome.")}
          checked={sound}
          onChange={setSound}
        />
        {canShareToRooms && (
          <Toggle
            label={t("Share ke semua breakout room")}
            hint={t("Tidak berlaku untuk whiteboard. Anotasi hanya terlihat di ruangan ini.")}
            checked={toRooms}
            onChange={setToRooms}
          />
        )}
        <Toggle label={t("Optimalkan untuk video")} checked={optimizeForVideo} onChange={setOptimize} />
      </div>
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
    </Modal>
  );
}

function SourceFace({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span className="flex h-28 flex-col items-center justify-center gap-2 rounded-xl border border-line px-2 text-center text-sm hover:border-brand hover:bg-brand-soft [&_svg]:size-6 [&_svg]:text-brand">
      {icon}
      {label}
    </span>
  );
}

function Source({ icon, label, onClick }: { icon: ReactNode; label: string; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-xl">
      <SourceFace icon={icon} label={label} />
    </button>
  );
}

function RegionPicker({
  source,
  onPick,
  onCancel,
}: {
  source: CapturedShare;
  onPick(region: Region): void;
  onCancel(): void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [origin, setOrigin] = useState<[number, number] | null>(null);
  const [region, setRegion] = useState<Region>({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 });

  useEffect(() => {
    video.current!.srcObject = new MediaStream([source.video!]);
  }, [source]);

  const pointAt = (event: PointerEvent<HTMLDivElement>): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  };
  const usable = region.width > 0.03 && region.height > 0.03;

  return (
    <Modal
      title={t("Pilih bagian layar")}
      size="lg"
      onClose={onCancel}
      footer={
        <>
          <Button variant="quiet" onClick={onCancel}>
            {t("Batal")}
          </Button>
          <Button disabled={!usable} onClick={() => onPick(region)}>
            {t("Share bagian ini")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">{t("Seret di atas gambar untuk menandai area. Hanya area itu yang dikirim.")}</p>
      <div
        className="relative cursor-crosshair touch-none overflow-hidden rounded-lg bg-black"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setOrigin(pointAt(event));
        }}
        onPointerMove={(event) => {
          if (!origin) return;
          const [x, y] = pointAt(event);
          setRegion({
            x: Math.min(origin[0], x),
            y: Math.min(origin[1], y),
            width: Math.abs(x - origin[0]),
            height: Math.abs(y - origin[1]),
          });
        }}
        onPointerUp={() => setOrigin(null)}
      >
        <video ref={video} autoPlay muted playsInline className="block w-full" />
        <div
          className="pointer-events-none absolute border-2 border-speaking shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
          style={{
            left: `${region.x * 100}%`,
            top: `${region.y * 100}%`,
            width: `${region.width * 100}%`,
            height: `${region.height * 100}%`,
          }}
        />
      </div>
    </Modal>
  );
}
