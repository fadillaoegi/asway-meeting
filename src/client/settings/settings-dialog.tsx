"use client";

import { Ban, ImagePlus, Volume2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type AvatarKind, AVATARS, drawAvatar, IDLE_POSE } from "@/client/avatars";
import { FILTER_CSS } from "@/client/gateways/video-effects";
import { useDevices, useMicLevel } from "@/client/hooks";
import { type Preferences, usePreferences, type VideoFilter } from "@/client/preferences";
import { Button, cx, Field, Modal, Select, Toggle } from "@/client/ui";
import { useCameraPreview } from "./use-camera-preview";

export type SettingsTab = "video" | "audio" | "effects" | "general";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
  { id: "effects", label: "Latar & efek" },
  { id: "general", label: "Umum & pintasan" },
];

const BACKGROUNDS = [
  { url: "/backgrounds/studio.jpg", label: "Studio" },
  { url: "/backgrounds/library.jpg", label: "Ruang baca" },
  { url: "/backgrounds/dusk.jpg", label: "Senja" },
  { url: "/backgrounds/garden.jpg", label: "Kebun" },
];

const FILTERS: Record<VideoFilter, string> = {
  bright: "Cerah",
  warm: "Hangat",
  cool: "Sejuk",
  vivid: "Tajam",
  sepia: "Sepia",
  mono: "Hitam putih",
};

const SHORTCUTS = [
  ["Tahan Spasi", "Bicara sementara saat mute"],
  ["Alt + A", "Mute / unmute"],
  ["Alt + V", "Nyalakan / matikan video"],
  ["Alt + S", "Share screen"],
  ["Alt + H", "Buka / tutup chat"],
  ["Alt + U", "Buka / tutup participants"],
  ["Alt + Y", "Angkat / turunkan tangan"],
  ["Alt + R", "Mulai / hentikan rekaman"],
  ["Alt + W", "Ganti speaker / gallery view"],
  ["Alt + F", "Layar penuh"],
];

export function DeviceSelect({
  label,
  devices,
  value,
  onChange,
}: {
  label: string;
  devices: MediaDeviceInfo[];
  value: string;
  onChange(id: string): void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <Select
          id={id}
          value={devices.some((d) => d.deviceId === value) ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Bawaan sistem</option>
          {devices
            .filter((d) => d.deviceId !== "default")
            .map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `Perangkat ${index + 1}`}
              </option>
            ))}
        </Select>
      )}
    </Field>
  );
}

export function LevelMeter({ level }: { level: number }) {
  return (
    <div className="flex gap-1" role="meter" aria-label="Level mikrofon" aria-valuenow={Math.round(level * 100)}>
      {Array.from({ length: 16 }, (_, i) => (
        <span key={i} className={cx("h-2 flex-1 rounded-sm", level * 16 > i ? "bg-brand" : "bg-line")} />
      ))}
    </div>
  );
}

async function playTestTone(speakerId: string) {
  const context = new AudioContext();
  const output = context.createMediaStreamDestination();
  const audio = new Audio();
  audio.srcObject = output.stream;
  if (speakerId && "setSinkId" in audio) await audio.setSinkId(speakerId);
  await audio.play();
  [523, 659, 784].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const at = context.currentTime + index * 0.25;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.15, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
    oscillator.connect(gain).connect(output);
    oscillator.start(at);
    oscillator.stop(at + 0.4);
  });
  await new Promise((resolve) => setTimeout(resolve, 1300));
  audio.pause();
  await context.close();
}

export function SettingsDialog({
  initialTab = "video",
  onClose,
}: {
  initialTab?: SettingsTab;
  onClose(): void;
}) {
  const [tab, setTab] = useState(initialTab);
  return (
    <Modal title="Pengaturan" size="lg" onClose={onClose}>
      <div className="flex flex-col gap-6 sm:min-h-96 sm:flex-row">
        <div role="tablist" className="flex shrink-0 gap-1 overflow-x-auto sm:w-44 sm:flex-col">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cx(
                "rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap",
                tab === id ? "bg-brand-soft font-medium text-brand-strong" : "hover:bg-paper",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="min-w-0 flex-1">
          {tab === "video" && <VideoTab />}
          {tab === "audio" && <AudioTab />}
          {tab === "effects" && <EffectsTab />}
          {tab === "general" && <GeneralTab />}
        </div>
      </div>
    </Modal>
  );
}

function CameraPreview() {
  const mirror = usePreferences((s) => s.mirror);
  const { videoRef, ready, error } = useCameraPreview(true);
  return (
    <div className="relative grid aspect-video place-items-center overflow-hidden rounded-xl bg-stage text-sm text-fog">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={cx("absolute inset-0 size-full object-cover", mirror && "-scale-x-100")}
      />
      {!ready && <p className="px-6 text-center">{error || "Menyalakan kamera…"}</p>}
    </div>
  );
}

function VideoTab() {
  const p = usePreferences();
  const { cams } = useDevices();
  return (
    <div className="flex flex-col gap-4">
      <CameraPreview />
      <DeviceSelect label="Kamera" devices={cams} value={p.camId} onChange={(camId) => p.set({ camId })} />
      <Toggle label="Video HD" checked={p.hd} onChange={(hd) => p.set({ hd })} />
      <Toggle
        label="Cerminkan video saya"
        hint="Hanya di layar Anda; orang lain tetap melihat arah sebenarnya."
        checked={p.mirror}
        onChange={(mirror) => p.set({ mirror })}
      />
      <Toggle
        label="Sembunyikan video saya dari layar sendiri"
        checked={p.hideSelf}
        onChange={(hideSelf) => p.set({ hideSelf })}
      />
      <Toggle
        label="Sembunyikan peserta tanpa video"
        checked={p.hideNonVideo}
        onChange={(hideNonVideo) => p.set({ hideNonVideo })}
      />
      <Field label="Peserta per halaman di gallery view">
        {(id) => (
          <Select
            id={id}
            className="max-w-32"
            value={p.gallerySize}
            onChange={(e) => p.set({ gallerySize: Number(e.target.value) as 25 | 49 })}
          >
            <option value={25}>25</option>
            <option value={49}>49</option>
          </Select>
        )}
      </Field>
    </div>
  );
}

function AudioTab() {
  const p = usePreferences();
  const { mics, speakers } = useDevices();
  const { level, failed } = useMicLevel(true, p.micId);
  const [playing, setPlaying] = useState(false);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <DeviceSelect
            label="Speaker"
            devices={speakers}
            value={p.speakerId}
            onChange={(speakerId) => p.set({ speakerId })}
          />
        </div>
        <Button
          variant="quiet"
          disabled={playing}
          onClick={() => {
            setPlaying(true);
            void playTestTone(p.speakerId).finally(() => setPlaying(false));
          }}
        >
          <Volume2 className="size-4" /> {playing ? "Memutar…" : "Tes speaker"}
        </Button>
      </div>
      <DeviceSelect label="Mikrofon" devices={mics} value={p.micId} onChange={(micId) => p.set({ micId })} />
      {failed ? (
        <p className="text-sm text-danger">Mikrofon tidak bisa diakses.</p>
      ) : (
        <LevelMeter level={level} />
      )}
      <Toggle
        label="Redam kebisingan latar"
        checked={p.noiseSuppression && !p.originalSound}
        disabled={p.originalSound}
        onChange={(noiseSuppression) => p.set({ noiseSuppression })}
      />
      <Toggle
        label="Original sound untuk musisi"
        hint="Mematikan peredam kebisingan, peredam gema, dan pengatur volume otomatis. Pakai headphone."
        checked={p.originalSound}
        onChange={(originalSound) => p.set({ originalSound })}
      />
    </div>
  );
}

function EffectOption({
  label,
  selected,
  onSelect,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cx("rounded-xl border-2 p-0.5 text-xs", selected ? "border-brand" : "border-transparent")}
    >
      <span className="grid aspect-video place-items-center overflow-hidden rounded-lg bg-paper">{children}</span>
      <span className="block py-1">{label}</span>
    </button>
  );
}

function AvatarThumbnail({ avatar }: { avatar: AvatarKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    drawAvatar(canvas.getContext("2d")!, avatar, IDLE_POSE, canvas.width, canvas.height);
  }, [avatar]);
  return <canvas ref={ref} width={256} height={144} aria-hidden className="size-full object-cover" />;
}

function EffectsTab() {
  const { effect, set } = usePreferences();
  const [uploaded, setUploaded] = useState<string | null>(
    effect.kind === "image" && effect.url.startsWith("blob:") ? effect.url : null,
  );
  const choose = (next: Preferences["effect"]) => set({ effect: next });
  const images = [...BACKGROUNDS, ...(uploaded ? [{ url: uploaded, label: "Unggahan" }] : [])];
  return (
    <div className="flex flex-col gap-4">
      <CameraPreview />
      <section>
        <h3 className="mb-2 text-sm font-medium">Latar belakang</h3>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-4">
          <EffectOption label="Tidak ada" selected={effect.kind === "none"} onSelect={() => choose({ kind: "none" })}>
            <Ban className="size-5 text-muted" />
          </EffectOption>
          <EffectOption label="Blur" selected={effect.kind === "blur"} onSelect={() => choose({ kind: "blur" })}>
            <span className="size-8 rounded-full bg-brand blur-sm" />
          </EffectOption>
          {images.map(({ url, label }) => (
            <EffectOption
              key={url}
              label={label}
              selected={effect.kind === "image" && effect.url === url}
              onSelect={() => choose({ kind: "image", url })}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- bisa berupa blob: dari pengguna */}
              <img src={url} alt="" className="size-full object-cover" />
            </EffectOption>
          ))}
          <label className="cursor-pointer rounded-xl border-2 border-transparent p-0.5 text-center text-xs focus-within:border-brand">
            <span className="grid aspect-video place-items-center rounded-lg border border-dashed border-line">
              <ImagePlus className="size-5 text-muted" />
            </span>
            <span className="block py-1">Unggah gambar</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const url = URL.createObjectURL(file);
                setUploaded(url);
                choose({ kind: "image", url });
              }}
            />
          </label>
        </div>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-medium">Avatar</h3>
        <p className="mb-2 text-xs text-muted">
          Mengikuti gerak kepala, mata, dan mulut Anda. Gambar kamera asli tidak dikirim.
        </p>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-4">
          {(Object.entries(AVATARS) as [AvatarKind, string][]).map(([avatar, label]) => (
            <EffectOption
              key={avatar}
              label={label}
              selected={effect.kind === "avatar" && effect.avatar === avatar}
              onSelect={() => choose({ kind: "avatar", avatar })}
            >
              <AvatarThumbnail avatar={avatar} />
            </EffectOption>
          ))}
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-medium">Filter video</h3>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
          {(Object.entries(FILTERS) as [VideoFilter, string][]).map(([filter, label]) => (
            <EffectOption
              key={filter}
              label={label}
              selected={effect.kind === "filter" && effect.filter === filter}
              onSelect={() => choose({ kind: "filter", filter })}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- contoh kecil statis */}
              <img
                src="/backgrounds/dusk.jpg"
                alt=""
                className="size-full object-cover"
                style={{ filter: FILTER_CSS[filter] }}
              />
            </EffectOption>
          ))}
        </div>
      </section>
    </div>
  );
}

function GeneralTab() {
  const p = usePreferences();
  return (
    <div className="flex flex-col gap-4">
      <Toggle
        label="Tahan Spasi untuk bicara sementara"
        checked={p.pushToTalk}
        onChange={(pushToTalk) => p.set({ pushToTalk })}
      />
      <Toggle
        label="Bunyi saat ada yang masuk, keluar, atau mengirim chat"
        checked={p.chime}
        onChange={(chime) => p.set({ chime })}
      />
      <h3 className="mt-2 text-sm font-medium">Pintasan keyboard</h3>
      <dl className="divide-y divide-line text-sm">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="flex justify-between gap-4 py-2">
            <dt>{action}</dt>
            <dd className="font-mono text-xs text-muted">{keys}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
