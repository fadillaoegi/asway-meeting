"use client";

import { Info, LayoutGrid, Lock, PictureInPicture2, ShieldCheck } from "lucide-react";
import { useEffect } from "react";
import type { ImmersiveScene } from "@/contracts";
import { formatDuration } from "@/client/format";
import { useNow } from "@/client/hooks";
import { msg, t, translate } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { Button, cx, MenuDivider, MenuItem, MenuLabel, Modal, Popover } from "@/client/ui";
import { BreakoutBar, BreakoutPrompts } from "./breakout";
import { CaptionsOverlay } from "./captions";
import { ChatPanel } from "./chat-panel";
import { useController, useMe, useMeeting, useView } from "./context";
import { RoomDialogs } from "./dialogs";
import { ParticipantsPanel } from "./participants-panel";
import { PollPrompt } from "./polls";
import { RecordingIndicator, RecordingPrompts } from "./recording";
import { Stage } from "./stage";
import type { Layout, ShareLayout } from "./store";
import { useVideoTrack } from "./tile";
import { Toolbar } from "./toolbar";

export function MeetingRoom() {
  const { participantsOpen, chatOpen } = useMeeting(({ participantsOpen, chatOpen }) => ({
    participantsOpen,
    chatOpen,
  }));
  useShortcuts();
  return (
    <div className="flex h-dvh flex-col bg-stage text-white">
      <TopBar />
      <BreakoutBar />
      <div className="relative flex min-h-0 flex-1">
        <main className="relative min-h-0 min-w-0 flex-1 p-2">
          <Stage />
          <CaptionsOverlay />
        </main>
        {(participantsOpen || chatOpen) && (
          <aside className="on-dark flex w-80 shrink-0 flex-col divide-y divide-edge border-l border-edge bg-bar max-md:absolute max-md:inset-0 max-md:z-20 max-md:w-full">
            {participantsOpen && <ParticipantsPanel />}
            {chatOpen && <ChatPanel />}
          </aside>
        )}
      </div>
      <Toolbar />
      <RoomDialogs />
      <Prompt />
      <BreakoutPrompts />
      <PollPrompt />
      <RecordingPrompts />
      <Notices />
    </div>
  );
}

const LAYOUTS: { value: Layout; label: string }[] = [
  { value: "speaker", label: "Speaker" },
  { value: "gallery", label: "Gallery" },
];
const SHARE_LAYOUTS: { value: ShareLayout; label: string }[] = [
  { value: "standard", label: msg("Standar") },
  { value: "side-speaker", label: "Side-by-side: Speaker" },
  { value: "side-gallery", label: "Side-by-side: Gallery" },
];
const SCENES: { value: ImmersiveScene; label: string }[] = [
  { value: "none", label: msg("Nonaktif") },
  { value: "auditorium", label: "Auditorium" },
  { value: "classroom", label: msg("Ruang kelas") },
  { value: "cafe", label: msg("Kafe") },
];

const TOP_BUTTON = "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs hover:bg-white/10 [&_svg]:size-4";

function TopBar() {
  const controller = useController();
  const me = useMe();
  const { topic, settings, participants, e2ee } = useView();
  const { layout, shareLayout, pinned } = useMeeting(({ layout, shareLayout, pinned }) => ({
    layout,
    shareLayout,
    pinned,
  }));
  const sharing = participants.some((p) => p.share && p.share.kind !== "audio");
  const audioSharer = participants.find((p) => p.share?.kind === "audio");

  return (
    <header className="on-dark flex h-11 shrink-0 items-center justify-between gap-2 px-2">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          className={TOP_BUTTON}
          onClick={() => controller.store.setState({ dialog: { kind: "info" } })}
        >
          <Info /> <span className="truncate">{topic}</span>
        </button>
        <ShieldCheck
          aria-label={e2ee ? t("Terenkripsi ujung ke ujung") : t("Koneksi terenkripsi")}
          className="size-4 shrink-0 text-[#7fd6c8]"
        />
        {e2ee && <span className="shrink-0 text-xs text-[#7fd6c8]">E2EE</span>}
        {settings.locked && <Lock aria-label={t("Rapat dikunci")} className="size-4 shrink-0 text-[#f2c14b]" />}
        <RecordingIndicator />
        {audioSharer && (
          <span className="truncate text-xs text-fog">
            {audioSharer.id === me.id
              ? t("Anda berbagi suara komputer")
              : t("{name} berbagi suara komputer", { name: audioSharer.name })}
            {audioSharer.id === me.id && (
              <button type="button" className="ml-2 underline" onClick={() => void controller.stopShare()}>
                {t("Hentikan")}
              </button>
            )}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Timer />
        <PictureInPictureButton />
        <Popover
          align="end"
          trigger={(props) => (
            <button type="button" {...props} className={TOP_BUTTON}>
              <LayoutGrid /> View
            </button>
          )}
        >
          {(close) => (
            <>
              {sharing
                ? SHARE_LAYOUTS.map(({ value, label }) => (
                    <MenuItem
                      key={value}
                      checked={shareLayout === value}
                      onClick={() => (close(), controller.store.setState({ shareLayout: value }))}
                    >
                      {translate(label)}
                    </MenuItem>
                  ))
                : LAYOUTS.map(({ value, label }) => (
                    <MenuItem
                      key={value}
                      checked={layout === value}
                      onClick={() => (close(), controller.store.setState({ layout: value, pinned: [] }))}
                    >
                      {translate(label)}
                    </MenuItem>
                  ))}
              {pinned.length > 0 && (
                <MenuItem onClick={() => (close(), controller.store.setState({ pinned: [] }))}>
                  {t("Lepas semua pin")}
                </MenuItem>
              )}
              {me.isPrivileged && (
                <>
                  <MenuDivider />
                  <MenuLabel>{t("Immersive view untuk semua")}</MenuLabel>
                  {SCENES.map(({ value, label }) => (
                    <MenuItem
                      key={value}
                      checked={settings.immersive === value}
                      onClick={() => {
                        close();
                        void controller.send({ name: "update_settings", changes: { immersive: value } });
                      }}
                    >
                      {translate(label)}
                    </MenuItem>
                  ))}
                </>
              )}
              <MenuDivider />
              <MenuItem onClick={() => (close(), toggleFullscreen())}>{t("Layar penuh")}</MenuItem>
            </>
          )}
        </Popover>
      </div>
    </header>
  );
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen();
}

function Timer() {
  const { liveSince, endsAt } = useView();
  const offset = useMeeting((s) => s.clockOffset);
  const now = useNow() + offset;
  if (!liveSince) return null;
  const remaining = endsAt ? endsAt - now : null;
  const ending = remaining !== null && remaining < 10 * 60_000;
  return (
    <span className={cx("px-2 text-xs tabular-nums", ending ? "text-[#f2c14b]" : "text-fog")}>
      {ending ? t("Sisa {time}", { time: formatDuration(remaining) }) : formatDuration(now - liveSince)}
    </span>
  );
}

/** Video kecil yang tetap terlihat saat pindah aplikasi, mengikuti pembicara aktif. */
function PictureInPictureButton() {
  const controller = useController();
  const { participants, selfId } = useView();
  const activeSpeaker = useMeeting((s) => s.activeSpeaker);
  const sharer = participants.find((p) => p.share && !["audio", "whiteboard"].includes(p.share.kind) && p.id !== selfId);
  const speaker =
    participants.find((p) => p.id === activeSpeaker && p.cam) ??
    participants.find((p) => p.cam && p.id !== selfId) ??
    participants.find((p) => p.cam);
  const { ref, active } = useVideoTrack(sharer?.id ?? speaker?.id ?? null, sharer ? "share" : "cam");
  if (!document.pictureInPictureEnabled) return null;
  return (
    <>
      <video ref={ref} autoPlay muted playsInline className="pointer-events-none absolute -z-10 h-45 w-80 opacity-0" />
      <button
        type="button"
        aria-label="Picture-in-picture"
        title="Picture-in-picture"
        className={TOP_BUTTON}
        onClick={() => {
          if (document.pictureInPictureElement) void document.exitPictureInPicture();
          else if (!active) controller.toast(t("Belum ada video untuk ditampilkan"));
          else {
            ref.current
              ?.requestPictureInPicture()
              .catch(() => controller.toast(t("Picture-in-picture tidak tersedia"), "error"));
          }
        }}
      >
        <PictureInPicture2 />
      </button>
    </>
  );
}

function Prompt() {
  const controller = useController();
  const prompt = useMeeting((s) => s.prompt);
  if (!prompt) return null;
  const mic = prompt === "unmute";
  return (
    <Modal
      title={mic ? t("Host meminta Anda unmute") : t("Host meminta Anda menyalakan video")}
      size="sm"
      onClose={() => controller.answerPrompt(false)}
      footer={
        <>
          <Button variant="quiet" onClick={() => controller.answerPrompt(false)}>
            {mic ? t("Tetap mute") : t("Nanti saja")}
          </Button>
          <Button onClick={() => controller.answerPrompt(true)}>{mic ? "Unmute" : "Start Video"}</Button>
        </>
      }
    >
      <p className="text-sm text-muted">
        {mic
          ? t("Mikrofon Anda baru menyala setelah Anda menyetujuinya.")
          : t("Kamera Anda baru menyala setelah Anda menyetujuinya.")}
      </p>
    </Modal>
  );
}

function Notices() {
  const controller = useController();
  const { reconnecting, audioBlocked, toasts, undecryptable } = useMeeting(({ reconnecting, audioBlocked, toasts, undecryptable }) => ({
    undecryptable,
    reconnecting,
    audioBlocked,
    toasts,
  }));
  // Turun sedikit supaya tidak menutupi tombol di baris breakout.
  const barShown = useMeeting((s) => ["open", "closing"].includes(s.view?.breakout.status ?? "none"));
  return (
    <div className={cx("pointer-events-none fixed inset-x-0", barShown ? "top-28" : "top-14", "z-30 flex flex-col items-center gap-2 px-4 text-sm")}>
      {reconnecting && (
        <p role="status" className="rounded-lg bg-[#f2c14b] px-4 py-2 text-ink">
          {t("Koneksi terputus. Menyambung ulang…")}
        </p>
      )}
      {undecryptable && (
        <p role="alert" className="pointer-events-auto flex items-center gap-3 rounded-lg bg-danger px-4 py-2">
          {t("Ada video atau suara yang tidak bisa dibuka. Cocokkan kunci enkripsinya dengan host.")}
          <button type="button" className="underline" onClick={() => controller.store.setState({ undecryptable: false })}>
            {t("Tutup")}
          </button>
        </p>
      )}
      {audioBlocked && (
        <button
          type="button"
          onClick={() => void controller.media.unblockAudio()}
          className="pointer-events-auto rounded-lg bg-brand px-4 py-2 font-medium"
        >
          {t("Klik untuk menyalakan suara rapat")}
        </button>
      )}
      <div role="status" className="flex flex-col items-center gap-2">
        {toasts.map((toast) => (
          <p
            key={toast.id}
            className={cx(
              "animate-float-up max-w-md rounded-lg px-4 py-2 shadow-lg",
              toast.tone === "error" ? "bg-danger" : "bg-raised",
            )}
          >
            {toast.text}
          </p>
        ))}
      </div>
    </div>
  );
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]") !== null;

function useShortcuts() {
  const controller = useController();
  useEffect(() => {
    const actions: Record<string, () => void> = {
      KeyA: () => void controller.toggleMic(),
      KeyV: () => void controller.toggleCam(),
      KeyS: () =>
        controller.self()?.share
          ? void controller.stopShare()
          : controller.store.setState({ dialog: { kind: "share" } }),
      KeyH: controller.toggleChat,
      KeyU: controller.toggleParticipants,
      KeyY: () => void controller.send({ name: "raise_hand", raised: !controller.self()?.handRaisedAt }),
      KeyW: () =>
        controller.store.setState((s) => ({ layout: s.layout === "speaker" ? "gallery" : "speaker" })),
      KeyR: () =>
        controller.self()?.recording ? void controller.stopRecording() : void controller.startRecording(),
      KeyF: toggleFullscreen,
    };
    const down = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && actions[event.code]) {
        event.preventDefault();
        if (!event.repeat) actions[event.code]();
        return;
      }
      if (event.code !== "Space" || isTyping(event.target) || document.querySelector("dialog[open]")) return;
      if (!usePreferences.getState().pushToTalk) return;
      // Tanpa ini, Spasi juga menekan tombol yang sedang fokus.
      event.preventDefault();
      if (!event.repeat) controller.pushToTalk(true);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space" || isTyping(event.target)) return;
      if (usePreferences.getState().pushToTalk) event.preventDefault();
      controller.pushToTalk(false);
    };
    const release = () => controller.pushToTalk(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [controller]);
}
