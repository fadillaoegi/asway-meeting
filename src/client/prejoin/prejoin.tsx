"use client";

import { Mic, MicOff, Settings, Video, VideoOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import type { PublicMeetingView } from "@/contracts";
import { formatCode } from "@/client/format";
import { openSignIn } from "@/client/gateways/identity";
import { isKey, normalizeKey } from "@/client/gateways/e2ee";
import { ApiError } from "@/client/gateways/http";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { useDevices, useMicLevel } from "@/client/hooks";
import { t } from "@/client/i18n";
import { ownPhoto } from "@/client/photo";
import { usePreferences } from "@/client/preferences";
import { PhotoPicker } from "@/client/settings/photo-picker";
import { DeviceSelect, LevelMeter, SettingsDialog } from "@/client/settings/settings-dialog";
import { useCameraPreview } from "@/client/settings/use-camera-preview";
import { Avatar, Button, cx, Field, Input } from "@/client/ui";

export function Prejoin({
  code,
  initialPasscode,
  initialKey,
  onJoin,
}: {
  code: string;
  initialPasscode: string;
  initialKey: string;
  onJoin(passcode: string, e2eeKey: string): Promise<void>;
}) {
  const p = usePreferences();
  const router = useRouter();
  const [meeting, setMeeting] = useState<PublicMeetingView | null>(null);
  const [passcode, setPasscode] = useState(initialPasscode);
  const [passcodeRejected, setPasscodeRejected] = useState(false);
  const [e2eeKey, setKey] = useState(initialKey);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const previewing = !settingsOpen && !joining;
  const { videoRef, ready: cameraReady, error: cameraError } = useCameraPreview(p.camOn && previewing);
  const mic = useMicLevel(p.micOn && previewing, p.micId);
  const { mics, cams, speakers } = useDevices(cameraReady);

  const isOwner = meeting?.viewer === "owner";
  const asksPasscode = meeting?.requiresPasscode && !isOwner && (!initialPasscode || passcodeRejected);

  useEffect(() => {
    meetingsApi.lookup(code).then(setMeeting, (e: Error) => setError(e.message));
  }, [code]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (meeting?.e2ee && !isKey(e2eeKey)) {
      return setError(t("Kunci enkripsi terdiri dari 20 huruf dan angka. Minta kepada host."));
    }
    setJoining(true);
    setError("");
    try {
      await onJoin(passcode, normalizeKey(e2eeKey));
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.code === "wrong_passcode") setPasscodeRejected(true);
      setJoining(false);
    }
  }

  if (!meeting) {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        {error ? (
          <div>
            <h1 className="text-xl font-semibold">{error}</h1>
            <p className="mt-2 text-sm text-muted">
              {t("Periksa lagi ID {code} atau minta link baru.", { code: formatCode(code) })}
            </p>
            <Button className="mt-6" onClick={() => router.push("/")}>
              {t("Ke beranda")}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted">{t("Memuat rapat…")}</p>
        )}
      </main>
    );
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center gap-8 p-6 lg:grid-cols-[3fr_2fr] lg:gap-12">
      <section>
        <div className="relative grid aspect-video place-items-center overflow-hidden rounded-2xl bg-stage text-fog">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className={cx(
              "absolute inset-0 size-full object-cover",
              p.mirror && "-scale-x-100",
              !cameraReady && "invisible",
            )}
          />
          {!cameraReady &&
            (cameraError ? (
              <p className="max-w-sm px-6 text-center text-sm">{cameraError}</p>
            ) : (
              <Avatar name={p.name || "?"} photo={ownPhoto(p.photo)} className="mb-14 size-20 text-3xl sm:size-28" />
            ))}
          <div className="on-dark absolute inset-x-0 bottom-0 flex justify-center gap-3 p-4">
            <RoundToggle
              on={p.micOn}
              label={p.micOn ? t("Matikan mikrofon") : t("Nyalakan mikrofon")}
              onClick={() => p.set({ micOn: !p.micOn })}
            >
              {p.micOn ? <Mic /> : <MicOff />}
            </RoundToggle>
            <RoundToggle
              on={p.camOn}
              label={p.camOn ? t("Matikan kamera") : t("Nyalakan kamera")}
              onClick={() => p.set({ camOn: !p.camOn })}
            >
              {p.camOn ? <Video /> : <VideoOff />}
            </RoundToggle>
            <RoundToggle on label={t("Pengaturan")} onClick={() => setSettingsOpen(true)}>
              <Settings />
            </RoundToggle>
          </div>
        </div>
        <div className="mt-3 h-6">
          {p.micOn &&
            (mic.failed ? (
              <p className="text-sm text-danger">{t("Mikrofon tidak bisa diakses. Anda tetap bisa bergabung.")}</p>
            ) : (
              <LevelMeter level={mic.level} />
            ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <DeviceSelect label={t("Mikrofon")} devices={mics} value={p.micId} onChange={(micId) => p.set({ micId })} />
          <DeviceSelect label={t("Kamera")} devices={cams} value={p.camId} onChange={(camId) => p.set({ camId })} />
          <DeviceSelect
            label="Speaker"
            devices={speakers}
            value={p.speakerId}
            onChange={(speakerId) => p.set({ speakerId })}
          />
        </div>
      </section>

      <form onSubmit={submit} className="flex flex-col justify-center gap-5">
        <div>
          <h1 className="text-2xl font-semibold text-balance">{meeting.topic}</h1>
          <p className="mt-1 text-sm text-muted">
            Meeting ID {formatCode(code)}
            {meeting.live && t(", sedang berlangsung")}
          </p>
        </div>
        <Field label={t("Nama Anda")}>
          {(id) => (
            <Input
              id={id}
              required
              autoFocus
              maxLength={64}
              autoComplete="name"
              value={p.name}
              onChange={(e) => p.set({ name: e.target.value })}
            />
          )}
        </Field>
        <PhotoPicker />
        {asksPasscode && (
          <Field label="Passcode">
            {(id) => (
              <Input
                id={id}
                required
                maxLength={10}
                autoComplete="off"
                className="font-mono"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
              />
            )}
          </Field>
        )}
        {meeting.e2ee && !initialKey && (
          <Field label={t("Kunci enkripsi")} hint={t("Rapat ini terenkripsi ujung ke ujung. Kunci ada di undangan dari host.")}>
            {(id) => (
              <Input
                id={id}
                required
                maxLength={30}
                autoComplete="off"
                className="font-mono"
                value={e2eeKey}
                onChange={(e) => setKey(e.target.value)}
              />
            )}
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" className="h-12 text-base" disabled={joining || !p.name.trim()}>
          {joining ? t("Menyambungkan…") : isOwner && !meeting.live ? t("Mulai rapat") : t("Gabung")}
        </Button>
        {meeting.viewer === "guest" && (
          <p className="text-center text-sm text-muted">
            {t("Anda host rapat ini?")}{" "}
            <button
              type="button"
              className="font-medium text-brand hover:underline"
              onClick={() => openSignIn("/login", window.location.href)}
            >
              {t("Masuk||akun")}
            </button>
          </p>
        )}
      </form>

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </main>
  );
}

function RoundToggle({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cx(
        "grid size-12 place-items-center rounded-full text-white [&_svg]:size-5",
        on ? "bg-black/55 hover:bg-black/70" : "bg-danger hover:bg-danger-strong",
      )}
    >
      {children}
    </button>
  );
}
