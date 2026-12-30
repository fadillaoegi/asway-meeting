"use client";

import { Volume2 } from "lucide-react";
import { useState } from "react";
import { CameraPreview } from "./camera-preview";
import { EffectsTab } from "./effects-tab";
import { LanguageSelect } from "./language-select";
import { PhotoPicker } from "./photo-picker";
import { useDevices, useMicLevel } from "@/client/hooks";
import { msg, t, translate } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { Button, cx, Field, Modal, Select, Toggle } from "@/client/ui";

export type SettingsTab = "video" | "audio" | "effects" | "profile" | "general";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
  { id: "effects", label: msg("Latar & efek") },
  { id: "profile", label: msg("Profil") },
  { id: "general", label: msg("Umum & pintasan") },
];

const SHORTCUTS = [
  [msg("Tahan Spasi"), msg("Bicara sementara saat mute")],
  ["Alt + A", "Mute / unmute"],
  ["Alt + V", msg("Nyalakan / matikan video")],
  ["Alt + S", "Share screen"],
  ["Alt + H", msg("Buka / tutup chat")],
  ["Alt + U", msg("Buka / tutup participants")],
  ["Alt + Y", msg("Angkat / turunkan tangan")],
  ["Alt + R", msg("Mulai / hentikan rekaman")],
  ["Alt + W", msg("Ganti speaker / gallery view")],
  ["Alt + F", msg("Layar penuh")],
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
          <option value="">{t("Bawaan sistem")}</option>
          {devices
            .filter((d) => d.deviceId !== "default")
            .map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || t("Perangkat {number}", { number: index + 1 })}
              </option>
            ))}
        </Select>
      )}
    </Field>
  );
}

export function LevelMeter({ level }: { level: number }) {
  return (
    <div className="flex gap-1" role="meter" aria-label={t("Level mikrofon")} aria-valuenow={Math.round(level * 100)}>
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
    <Modal title={t("Pengaturan")} size="lg" onClose={onClose}>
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
              {translate(label)}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="min-w-0 flex-1">
          {tab === "video" && <VideoTab />}
          {tab === "audio" && <AudioTab />}
          {tab === "effects" && <EffectsTab />}
          {tab === "profile" && <PhotoPicker />}
          {tab === "general" && <GeneralTab />}
        </div>
      </div>
    </Modal>
  );
}

function VideoTab() {
  const p = usePreferences();
  const { cams } = useDevices();
  return (
    <div className="flex flex-col gap-4">
      <CameraPreview />
      <DeviceSelect label={t("Kamera")} devices={cams} value={p.camId} onChange={(camId) => p.set({ camId })} />
      <Toggle label={t("Video HD")} checked={p.hd} onChange={(hd) => p.set({ hd })} />
      <Toggle
        label={t("Cerminkan video saya")}
        hint={t("Hanya di layar Anda; orang lain tetap melihat arah sebenarnya.")}
        checked={p.mirror}
        onChange={(mirror) => p.set({ mirror })}
      />
      <Toggle
        label={t("Sembunyikan video saya dari layar sendiri")}
        checked={p.hideSelf}
        onChange={(hideSelf) => p.set({ hideSelf })}
      />
      <Toggle
        label={t("Sembunyikan peserta tanpa video")}
        checked={p.hideNonVideo}
        onChange={(hideNonVideo) => p.set({ hideNonVideo })}
      />
      <Field label={t("Peserta per halaman di gallery view")}>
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
          <Volume2 className="size-4" /> {playing ? t("Memutar…") : t("Tes speaker")}
        </Button>
      </div>
      <DeviceSelect label={t("Mikrofon")} devices={mics} value={p.micId} onChange={(micId) => p.set({ micId })} />
      {failed ? (
        <p className="text-sm text-danger">{t("Mikrofon tidak bisa diakses.")}</p>
      ) : (
        <LevelMeter level={level} />
      )}
      <Toggle
        label={t("Redam kebisingan latar")}
        checked={p.noiseSuppression && !p.originalSound}
        disabled={p.originalSound}
        onChange={(noiseSuppression) => p.set({ noiseSuppression })}
      />
      <Toggle
        label={t("Original sound untuk musisi")}
        hint={t("Mematikan peredam kebisingan, peredam gema, dan pengatur volume otomatis. Pakai headphone.")}
        checked={p.originalSound}
        onChange={(originalSound) => p.set({ originalSound })}
      />
    </div>
  );
}

function GeneralTab() {
  const p = usePreferences();
  return (
    <div className="flex flex-col gap-4">
      <Field
        label={t("Bahasa")}
        hint={t("Otomatis mengikuti bahasa komputer atau pengaturan bahasa di browser.")}
      >
        {(id) => <LanguageSelect id={id} />}
      </Field>
      <Toggle
        label={t("Tahan Spasi untuk bicara sementara")}
        checked={p.pushToTalk}
        onChange={(pushToTalk) => p.set({ pushToTalk })}
      />
      <Toggle
        label={t("Bunyi saat ada yang masuk, keluar, atau mengirim chat")}
        checked={p.chime}
        onChange={(chime) => p.set({ chime })}
      />
      <h3 className="mt-2 text-sm font-medium">{t("Pintasan keyboard")}</h3>
      <dl className="divide-y divide-line text-sm">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="flex justify-between gap-4 py-2">
            <dt>{translate(action)}</dt>
            <dd className="font-mono text-xs text-muted">{translate(keys)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
