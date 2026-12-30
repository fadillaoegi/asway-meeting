"use client";

import {
  Captions,
  ChartColumn,
  ChevronUp,
  Circle,
  DoorOpen,
  Languages,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  ShieldCheck,
  SmilePlus,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import type { Feedback, SessionSettings } from "@/contracts";
import { useDevices } from "@/client/hooks";
import { msg, t, translate } from "@/client/i18n";
import { usePreferences } from "@/client/preferences";
import { cx, MenuDivider, MenuItem, MenuLabel, Popover } from "@/client/ui";
import { CaptionsMenu } from "./captions";
import { useController, useMe, useMeeting, useView } from "./context";
import { EmojiGrid, QUICK_REACTIONS } from "./emoji";
import { RecordMenu, useRecordMenu } from "./recording";
import { InterpretationMenu } from "./interpretation";
import type { RoomDialog } from "./store";
import { FEEDBACK } from "./tile";

function ToolButton({
  icon,
  label,
  badge,
  tone,
  ...props
}: ComponentProps<"button"> & {
  icon: ReactNode;
  label: string;
  badge?: number;
  tone?: "off" | "active";
}) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "relative flex h-14 min-w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 text-xs hover:bg-white/10 disabled:opacity-40 max-sm:h-12 max-sm:min-w-10 max-sm:px-1 [&_svg]:size-5",
        tone === "off" && "[&_svg]:text-[#ff8f92]",
        tone === "active" && "bg-white/10 [&_svg]:text-[#7fd6c8]",
      )}
    >
      {icon}
      <span className="whitespace-nowrap max-sm:sr-only">{label}</span>
      {badge ? (
        <span className="absolute top-1 right-3 min-w-4.5 max-sm:right-0 rounded-full bg-danger px-1 text-center text-[11px] leading-4.5">
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </button>
  );
}

function Caret({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  return (
    <Popover
      align="start"
      trigger={(props) => (
        <button type="button" {...props} aria-label={label} className="-ml-2 h-14 rounded-lg px-1 text-fog hover:bg-white/10 max-sm:hidden">
          <ChevronUp className="size-4" />
        </button>
      )}
    >
      {children}
    </Popover>
  );
}

export function Toolbar() {
  const controller = useController();
  const me = useMe();
  const view = useView();
  const { settings } = view;
  const record = useRecordMenu();
  const { mic, cam, unread, chatOpen, participantsOpen } = useMeeting(
    ({ mic, cam, unread, chatOpen, participantsOpen }) => ({ mic, cam, unread, chatOpen, participantsOpen }),
  );
  const show = (dialog: RoomDialog) => controller.store.setState({ dialog });

  const someoneSharing = view.participants.some((p) => p.share && p.id !== me.id);
  const shareBlocked =
    !me.isPrivileged &&
    (settings.shareWho === "hosts" ||
      (someoneSharing && settings.shareMode === "single" && settings.shareTakeover === "hosts"));

  const { breakout } = view;
  const breakoutActive = breakout.status === "open" || breakout.status === "closing";
  const canBreakout = me.isPrivileged || (breakoutActive && (breakout.assigned !== null || breakout.rooms.length > 0));

  const canPoll =
    me.isPrivileged || view.polls.some((p) => p.shared || (p.status === "open" && !p.answered));
  const openPolls = () =>
    me.isPrivileged ? show({ kind: "polls" }) : controller.store.setState({ dismissedPoll: "" });

  return (
    <footer className="on-dark flex shrink-0 items-center justify-between gap-2 bg-bar px-3 py-1.5 max-sm:gap-0 max-sm:px-1.5">
      <div className="flex">
        <ToolButton
          icon={mic ? <Mic /> : <MicOff />}
          tone={mic ? undefined : "off"}
          label={mic ? "Mute" : "Unmute"}
          onClick={() => void controller.toggleMic()}
        />
        <Caret label={t("Opsi audio")}>{(close) => <AudioMenu close={close} />}</Caret>
        <ToolButton
          icon={cam ? <Video /> : <VideoOff />}
          tone={cam ? undefined : "off"}
          label={cam ? "Stop Video" : "Start Video"}
          onClick={() => void controller.toggleCam()}
        />
        <Caret label={t("Opsi video")}>{(close) => <VideoMenu close={close} />}</Caret>
      </div>

      <div className="flex min-w-0 overflow-x-auto">
        <ToolButton
          icon={<Users />}
          label={`Participants (${view.participants.length})`}
          badge={view.waiting.length}
          tone={participantsOpen ? "active" : undefined}
          onClick={controller.toggleParticipants}
        />
        <ToolButton
          icon={<MessageSquare />}
          label="Chat"
          badge={unread}
          tone={chatOpen ? "active" : undefined}
          onClick={controller.toggleChat}
        />
        <ToolButton
          icon={<MonitorUp />}
          label="Share Screen"
          tone={me.share ? "active" : undefined}
          disabled={shareBlocked}
          title={shareBlocked ? t("Host membatasi share screen") : undefined}
          onClick={() => show({ kind: "share" })}
        />
        {me.isPrivileged && <Caret label={t("Opsi share screen")}>{() => <ShareOptions />}</Caret>}
        {/* Di layar sempit, keempatnya pindah ke menu Lainnya. */}
        <div className="flex max-xl:hidden">
          {record.hasMenu ? (
            <Popover
              trigger={(props) => (
                <ToolButton
                  {...props}
                  icon={<Circle className={record.active ? "fill-danger text-danger" : undefined} />}
                  label="Record"
                  tone={record.active ? "active" : undefined}
                />
              )}
            >
              {(close) => <RecordMenu close={close} />}
            </Popover>
          ) : (
            <ToolButton icon={<Circle />} label="Record" onClick={() => void controller.startRecording()} />
          )}
          {canBreakout && (
            <ToolButton
              icon={<DoorOpen />}
              label="Breakout Rooms"
              tone={breakoutActive ? "active" : undefined}
              onClick={() => show({ kind: "breakout" })}
            />
          )}
          {canPoll && <ToolButton icon={<ChartColumn />} label="Polls" onClick={openPolls} />}
          <Popover
            trigger={(props) => (
              <ToolButton
                {...props}
                icon={<Captions />}
                label="Captions"
                tone={settings.captions ? "active" : undefined}
              />
            )}
          >
            {(close) => <CaptionsMenu close={close} />}
          </Popover>
          {view.interpretation.active && (
            <Popover
              trigger={(props) => <ToolButton {...props} icon={<Languages />} label="Interpretation" tone="active" />}
            >
              {() => <InterpretationMenu />}
            </Popover>
          )}
        </div>
        <Popover
          trigger={(props) => <ToolButton {...props} icon={<SmilePlus />} label="Reactions" />}
        >
          {(close) => <ReactionsMenu close={close} />}
        </Popover>
        {me.isPrivileged && (
          <Popover trigger={(props) => <ToolButton {...props} icon={<ShieldCheck />} label="Host Tools" />}>
            {(close) => <HostTools close={close} show={show} />}
          </Popover>
        )}
        <Popover trigger={(props) => <ToolButton {...props} icon={<MoreHorizontal />} label={t("Lainnya")} />}>
          {(close) => (
            <>
              <div className="xl:hidden">
                {record.hasMenu ? (
                  <RecordMenu close={close} />
                ) : (
                  <MenuItem onClick={() => (close(), void controller.startRecording())}>{t("Rekam rapat")}</MenuItem>
                )}
                {canBreakout && (
                  <MenuItem onClick={() => (close(), show({ kind: "breakout" }))}>Breakout rooms</MenuItem>
                )}
                {canPoll && <MenuItem onClick={() => (close(), openPolls())}>{t("Polling dan kuis")}</MenuItem>}
                <details>
                  <summary className="rounded-lg px-3 py-2 hover:bg-white/10">{t("Live caption")}</summary>
                  <CaptionsMenu close={close} />
                </details>
                {view.interpretation.active && (
                  <details>
                    <summary className="rounded-lg px-3 py-2 hover:bg-white/10">{t("Interpretasi bahasa")}</summary>
                    <InterpretationMenu />
                  </details>
                )}
                <MenuDivider />
              </div>
              {me.isHost && view.cloud && !view.stream && (
                <MenuItem onClick={() => (close(), show({ kind: "stream" }))}>{t("Siarkan langsung")}</MenuItem>
              )}
              {me.isPrivileged && view.stream && (
                <MenuItem danger onClick={() => (close(), void controller.send({ name: "stream_stop" }))}>
                  {t("Hentikan siaran langsung")}
                </MenuItem>
              )}
              {me.isPrivileged && (
                <MenuItem onClick={() => (close(), show({ kind: "interpretation" }))}>
                  {t("Atur interpretasi bahasa")}
                </MenuItem>
              )}
              <MenuItem onClick={() => (close(), show({ kind: "settings", tab: "effects" }))}>
                {t("Latar dan efek")}
              </MenuItem>
              <MenuItem onClick={() => (close(), show({ kind: "settings", tab: "general" }))}>
                {t("Pengaturan dan pintasan")}
              </MenuItem>
              <MenuItem onClick={() => (close(), show({ kind: "info" }))}>{t("Info rapat dan undangan")}</MenuItem>
              <MenuItem onClick={() => (close(), show({ kind: "report" }))}>{t("Laporkan masalah")}</MenuItem>
            </>
          )}
        </Popover>
      </div>

      <LeaveButton show={show} />
    </footer>
  );
}

function AudioMenu({ close }: { close(): void }) {
  const p = usePreferences();
  const { mics, speakers } = useDevices();
  const controller = useController();
  const list = (devices: MediaDeviceInfo[], current: string, choose: (id: string) => void) => (
    <>
      <MenuItem checked={!devices.some((d) => d.deviceId === current)} onClick={() => choose("")}>
        {t("Bawaan sistem")}
      </MenuItem>
      {devices
        .filter((d) => d.deviceId !== "default")
        .map((d) => (
          <MenuItem key={d.deviceId} checked={d.deviceId === current} onClick={() => choose(d.deviceId)}>
            {d.label}
          </MenuItem>
        ))}
    </>
  );
  return (
    <>
      <MenuLabel>{t("Mikrofon")}</MenuLabel>
      {list(mics, p.micId, (micId) => p.set({ micId }))}
      <MenuLabel>Speaker</MenuLabel>
      {list(speakers, p.speakerId, (speakerId) => p.set({ speakerId }))}
      <MenuDivider />
      <MenuItem checked={p.originalSound} onClick={() => p.set({ originalSound: !p.originalSound })}>
        {t("Original sound untuk musisi")}
      </MenuItem>
      <MenuItem
        onClick={() => {
          close();
          controller.store.setState({ dialog: { kind: "settings", tab: "audio" } });
        }}
      >
        {t("Pengaturan audio dan tes speaker")}
      </MenuItem>
    </>
  );
}

function VideoMenu({ close }: { close(): void }) {
  const p = usePreferences();
  const { cams } = useDevices();
  const controller = useController();
  const show = (tab: "video" | "effects") => () => {
    close();
    controller.store.setState({ dialog: { kind: "settings", tab } });
  };
  return (
    <>
      <MenuLabel>{t("Kamera")}</MenuLabel>
      {cams.map((d, index) => (
        <MenuItem
          key={d.deviceId}
          checked={p.camId ? d.deviceId === p.camId : index === 0}
          onClick={() => p.set({ camId: d.deviceId })}
        >
          {d.label}
        </MenuItem>
      ))}
      <MenuDivider />
      <MenuItem
        checked={p.background.kind === "blur"}
        onClick={() => p.set({ background: { kind: p.background.kind === "blur" ? "none" : "blur" } })}
      >
        {t("Blur latar")}
      </MenuItem>
      <MenuItem onClick={show("effects")}>{t("Pilih latar dan filter")}</MenuItem>
      <MenuItem onClick={show("video")}>{t("Pengaturan video")}</MenuItem>
    </>
  );
}

function useUpdateSettings() {
  const controller = useController();
  return (changes: Partial<SessionSettings>) =>
    void controller.send({ name: "update_settings", changes });
}

function ShareOptions() {
  const { settings } = useView();
  const update = useUpdateSettings();
  return (
    <>
      <MenuLabel>{t("Berapa orang bisa share bersamaan")}</MenuLabel>
      <MenuItem checked={settings.shareMode === "single"} onClick={() => update({ shareMode: "single" })}>
        {t("Satu orang")}
      </MenuItem>
      <MenuItem checked={settings.shareMode === "multiple"} onClick={() => update({ shareMode: "multiple" })}>
        {t("Beberapa orang")}
      </MenuItem>
      <MenuLabel>{t("Siapa yang bisa share")}</MenuLabel>
      <MenuItem checked={settings.shareWho === "hosts"} onClick={() => update({ shareWho: "hosts" })}>
        {t("Hanya host dan co-host")}
      </MenuItem>
      <MenuItem checked={settings.shareWho === "all"} onClick={() => update({ shareWho: "all" })}>
        {t("Semua peserta")}
      </MenuItem>
      <MenuLabel>{t("Siapa yang bisa mengambil alih share")}</MenuLabel>
      <MenuItem checked={settings.shareTakeover === "hosts"} onClick={() => update({ shareTakeover: "hosts" })}>
        {t("Hanya host dan co-host")}
      </MenuItem>
      <MenuItem checked={settings.shareTakeover === "all"} onClick={() => update({ shareTakeover: "all" })}>
        {t("Semua peserta")}
      </MenuItem>
    </>
  );
}

function ReactionsMenu({ close }: { close(): void }) {
  const controller = useController();
  const me = useMe();
  const { settings } = useView();
  const allowed = me.isPrivileged || settings.allowReactions;
  const react = (emoji: string) => {
    close();
    void controller.send({ name: "react", emoji });
  };
  return (
    <div className="flex flex-col gap-1">
      {allowed ? (
        <>
          <div className="flex justify-between px-1">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={t("Reaksi {emoji}", { emoji })}
                onClick={() => react(emoji)}
                className="rounded-lg p-1.5 text-2xl hover:bg-white/10"
              >
                {emoji}
              </button>
            ))}
          </div>
          <details>
            <summary className="px-3 py-1 text-xs text-fog">{t("Emoji lainnya")}</summary>
            <EmojiGrid onPick={react} />
          </details>
          <div className="grid grid-cols-4 gap-1">
            {(Object.entries(FEEDBACK) as [Feedback, (typeof FEEDBACK)[Feedback]][]).map(([value, { icon, label }]) => (
              <button
                key={value}
                type="button"
                aria-pressed={me.feedback === value}
                onClick={() => {
                  close();
                  void controller.send({ name: "feedback", value: me.feedback === value ? null : value });
                }}
                className="rounded-lg p-1.5 text-xs hover:bg-white/10 aria-pressed:bg-white/15"
              >
                <span className="block text-lg">{icon}</span>
                {translate(label)}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="px-3 py-2 text-fog">{t("Host menonaktifkan reaksi.")}</p>
      )}
      <button
        type="button"
        onClick={() => {
          close();
          void controller.send({ name: "raise_hand", raised: !me.handRaisedAt });
        }}
        className="rounded-lg bg-white/10 py-2 hover:bg-white/20"
      >
        ✋ {me.handRaisedAt ? t("Turunkan tangan") : "Raise hand"}
      </button>
    </div>
  );
}

const PERMISSIONS: { key: keyof SessionSettings; label: string }[] = [
  { key: "allowUnmute", label: msg("Unmute sendiri") },
  { key: "allowVideo", label: msg("Menyalakan video") },
  { key: "allowRename", label: msg("Ganti nama||izin") },
  { key: "allowReactions", label: msg("Mengirim reaksi") },
  { key: "allowAnnotate", label: msg("Anotasi di share") },
  { key: "allowPhotos", label: msg("Menampilkan foto profil") },
];

function HostTools({ close, show }: { close(): void; show(dialog: RoomDialog): void }) {
  const { settings } = useView();
  const update = useUpdateSettings();
  return (
    <>
      <MenuItem checked={settings.locked} onClick={() => update({ locked: !settings.locked })}>
        {t("Kunci rapat")}
      </MenuItem>
      <MenuItem checked={settings.waitingRoom} onClick={() => update({ waitingRoom: !settings.waitingRoom })}>
        Waiting room
      </MenuItem>
      <MenuDivider />
      <MenuLabel>{t("Izinkan semua peserta")}</MenuLabel>
      <MenuItem
        checked={settings.shareWho === "all"}
        onClick={() => update({ shareWho: settings.shareWho === "all" ? "hosts" : "all" })}
      >
        Share screen
      </MenuItem>
      <MenuItem
        checked={settings.chat !== "none"}
        onClick={() => update({ chat: settings.chat === "none" ? "direct" : "none" })}
      >
        Chat
      </MenuItem>
      {PERMISSIONS.map(({ key, label }) => (
        <MenuItem key={key} checked={settings[key] === true} onClick={() => update({ [key]: !settings[key] })}>
          {translate(label)}
        </MenuItem>
      ))}
      <MenuDivider />
      <MenuItem danger onClick={() => (close(), show({ kind: "suspend" }))}>
        {t("Suspend aktivitas peserta")}
      </MenuItem>
    </>
  );
}

function LeaveButton({ show }: { show(dialog: RoomDialog): void }) {
  const controller = useController();
  const me = useMe();
  const { participants, breakout } = useView();
  return (
    <Popover
      align="end"
      trigger={(props) => (
        <button
          type="button"
          {...props}
          className="h-9 shrink-0 rounded-lg bg-danger px-4 text-sm max-sm:px-2.5 font-medium hover:bg-danger-strong"
        >
          {me.isHost ? "End" : "Leave"}
        </button>
      )}
    >
      {(close) => (
        <>
          {me.isHost && (
            <MenuItem danger onClick={() => (close(), void controller.send({ name: "end" }))}>
              End meeting for all
            </MenuItem>
          )}
          {breakout.current && (breakout.options.allowReturn || me.isPrivileged) && (
            <MenuItem onClick={() => (close(), void controller.send({ name: "breakout_return" }))}>
              Leave breakout room
            </MenuItem>
          )}
          <MenuItem
            onClick={() => {
              close();
              if (me.isHost && participants.length > 1) show({ kind: "assign-host" });
              else controller.leave();
            }}
          >
            Leave meeting
          </MenuItem>
        </>
      )}
    </Popover>
  );
}
