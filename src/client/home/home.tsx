"use client";

import { CalendarPlus, Link2, MoreHorizontal, Plus, Video } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { MeetingKind, OwnedMeetingView } from "@/contracts";
import {
  forgetMeeting,
  personalMeetingCode,
  rememberMeeting,
  rememberPersonalMeeting,
} from "@/client/gateways/identity";
import { forgetKey } from "@/client/gateways/e2ee";
import { meetingsApi } from "@/client/gateways/meetings-api";
import {
  formatCode,
  formatDateTime,
  inviteLink,
  parseInvite,
  RECURRENCE_LABEL,
} from "@/client/format";
import { useNow } from "@/client/hooks";
import { usePreferences } from "@/client/preferences";
import { Button, Field, Input, MenuItem, Modal, Popover } from "@/client/ui";
import { InviteDialog } from "./invite-dialog";
import { PrepareRoomsDialog } from "./prepare-rooms-dialog";
import { PreparePollsDialog } from "./prepare-polls-dialog";
import { RecordingsDialog } from "./recordings-dialog";
import { ReportDialog } from "./report-dialog";
import { ScheduleDialog } from "./schedule-dialog";

type Dialog =
  | { kind: "join" }
  | { kind: "schedule"; meeting?: OwnedMeetingView }
  | { kind: "invite" | "report" | "recordings" | "polls" | "rooms"; meeting: OwnedMeetingView }
  | null;

const open = (meeting: { code: string; passcode: string; e2eeKey?: string }) =>
  window.location.assign(inviteLink(meeting.code, meeting.passcode, meeting.e2eeKey));

export default function Home() {
  const name = usePreferences((s) => s.name);
  const [meetings, setMeetings] = useState<OwnedMeetingView[] | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const defaultTopic = name ? `Rapat ${name}` : "Rapat saya";

  const load = useCallback(async () => {
    try {
      setMeetings(await meetingsApi.listOwned());
    } catch (e) {
      setMeetings([]);
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hanya diisi setelah server menjawab
    void load();
  }, [load]);

  async function start(kind: Extract<MeetingKind, "instant" | "personal">) {
    setStarting(true);
    setError("");
    try {
      const existing = kind === "personal" && meetings?.find((m) => m.code === personalMeetingCode());
      if (existing) return open(existing);
      const { meeting, ownerToken } = await meetingsApi.create({
        kind,
        topic: kind === "personal" ? `Ruang pribadi ${name || "saya"}` : defaultTopic,
      });
      rememberMeeting({ code: meeting.code, ownerToken });
      if (kind === "personal") rememberPersonalMeeting(meeting.code);
      open(meeting);
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  }

  async function remove(meeting: OwnedMeetingView) {
    if (!window.confirm(`Hapus rapat “${meeting.topic}”? Link undangannya tidak akan berlaku lagi, dan rekaman cloud-nya ikut terhapus.`)) return;
    try {
      await meetingsApi.delete(meeting.code);
      forgetMeeting(meeting.code);
      forgetKey(meeting.code);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const upcoming = (meetings ?? [])
    .filter((m) => m.nextStartsAt !== null || m.live)
    .sort((a, b) => (a.nextStartsAt ?? 0) - (b.nextStartsAt ?? 0));
  const others = (meetings ?? [])
    .filter((m) => !upcoming.includes(m))
    .sort((a, b) => b.createdAt - a.createdAt);

  const row = (meeting: OwnedMeetingView) => (
    <MeetingRow
      key={meeting.code}
      meeting={meeting}
      onInvite={() => setDialog({ kind: "invite", meeting })}
      onRooms={() => setDialog({ kind: "rooms", meeting })}
      onPolls={() => setDialog({ kind: "polls", meeting })}
      onRecordings={() => setDialog({ kind: "recordings", meeting })}
      onReport={() => setDialog({ kind: "report", meeting })}
      onEdit={() => setDialog({ kind: "schedule", meeting })}
      onDelete={() => void remove(meeting)}
    />
  );

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5 sm:px-8">
      <header className="flex h-16 items-center">
        <span className="flex items-center gap-2 font-semibold">
          <span className="grid size-8 place-items-center rounded-lg bg-brand text-white">
            <Video className="size-4.5" />
          </span>
          Asway Meeting
        </span>
      </header>

      <main className="grid flex-1 content-start gap-10 py-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16 lg:py-16">
        <section>
          <Clock />
          <div className="mt-8 flex flex-col gap-3 sm:max-w-sm">
            <Button className="h-12 text-base" disabled={starting} onClick={() => void start("instant")}>
              <Video className="size-5" /> {starting ? "Menyiapkan…" : "Mulai rapat baru"}
            </Button>
            <Button variant="quiet" className="h-12 text-base" onClick={() => setDialog({ kind: "join" })}>
              <Plus className="size-5" /> Gabung rapat
            </Button>
            <Button variant="quiet" className="h-12 text-base" onClick={() => setDialog({ kind: "schedule" })}>
              <CalendarPlus className="size-5" /> Jadwalkan rapat
            </Button>
            <Button variant="ghost" disabled={starting} onClick={() => void start("personal")}>
              <Link2 className="size-4" /> Mulai dengan Personal Meeting ID
            </Button>
          </div>
          {error && (
            <p role="alert" className="mt-4 text-sm text-danger">
              {error}
            </p>
          )}
        </section>

        <section aria-label="Rapat Anda" className="flex flex-col gap-8">
          <div>
            <h2 className="mb-3 font-semibold">Akan datang</h2>
            {meetings === null ? (
              <p className="text-sm text-muted">Memuat…</p>
            ) : upcoming.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-6 text-sm text-muted">
                Belum ada rapat terjadwal. Rapat yang Anda jadwalkan akan muncul di sini.
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line bg-white">{upcoming.map(row)}</ul>
            )}
          </div>
          {others.length > 0 && (
            <div>
              <h2 className="mb-3 font-semibold">Sebelumnya dan ruang pribadi</h2>
              <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                {others.slice(0, 20).map(row)}
              </ul>
            </div>
          )}
        </section>
      </main>

      {dialog?.kind === "join" && <JoinDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === "schedule" && (
        <ScheduleDialog
          meeting={dialog.meeting}
          defaultTopic={defaultTopic}
          onClose={() => setDialog(null)}
          onSaved={(meeting) => {
            setDialog({ kind: "invite", meeting });
            void load();
          }}
        />
      )}
      {dialog?.kind === "invite" && (
        <InviteDialog meeting={dialog.meeting} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "polls" && (
        <PreparePollsDialog meeting={dialog.meeting} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "rooms" && (
        <PrepareRoomsDialog meeting={dialog.meeting} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "recordings" && (
        <RecordingsDialog meeting={dialog.meeting} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "report" && (
        <ReportDialog meeting={dialog.meeting} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

function Clock() {
  const now = new Date(useNow());
  return (
    <div>
      <p className="text-6xl font-semibold tracking-tight tabular-nums">
        {now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
      </p>
      <p className="mt-2 text-muted">
        {now.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
      </p>
    </div>
  );
}

function MeetingRow({
  meeting,
  onInvite,
  onPolls,
  onRooms,
  onRecordings,
  onReport,
  onEdit,
  onDelete,
}: {
  meeting: OwnedMeetingView;
  onInvite(): void;
  onPolls(): void;
  onRooms(): void;
  onRecordings(): void;
  onReport(): void;
  onEdit(): void;
  onDelete(): void;
}) {
  const { schedule, nextStartsAt } = meeting;
  const act = (close: () => void, action: () => void) => () => {
    close();
    action();
  };
  return (
    <li className="flex items-center gap-4 p-4">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {meeting.topic}
          {meeting.live && (
            <span className="ml-2 rounded-md bg-brand-soft px-1.5 py-0.5 text-xs text-brand-strong">
              Berlangsung
            </span>
          )}
        </p>
        <p className="mt-0.5 text-sm text-muted">
          {nextStartsAt ? formatDateTime(nextStartsAt) : formatCode(meeting.code)}
          {schedule && schedule.recurrence !== "none" && ` (${RECURRENCE_LABEL[schedule.recurrence].toLowerCase()})`}
        </p>
      </div>
      <Button variant="quiet" className="h-9" onClick={() => open(meeting)}>
        Mulai
      </Button>
      <Popover
        align="end"
        trigger={(props) => (
          <button
            type="button"
            {...props}
            aria-label={`Menu ${meeting.topic}`}
            className="rounded-lg p-2 text-muted hover:bg-paper"
          >
            <MoreHorizontal className="size-5" />
          </button>
        )}
      >
        {(close) => (
          <>
            <MenuItem onClick={act(close, onInvite)}>Lihat undangan</MenuItem>
            <MenuItem onClick={act(close, onPolls)}>Siapkan polling</MenuItem>
            <MenuItem onClick={act(close, onRooms)}>Siapkan breakout rooms</MenuItem>
            <MenuItem onClick={act(close, onRecordings)}>Rekaman cloud</MenuItem>
            <MenuItem onClick={act(close, onReport)}>Laporan kehadiran</MenuItem>
            <MenuItem onClick={act(close, onEdit)}>Ubah</MenuItem>
            <MenuItem danger onClick={act(close, onDelete)}>
              Hapus
            </MenuItem>
          </>
        )}
      </Popover>
    </li>
  );
}

function JoinDialog({ onClose }: { onClose(): void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const invite = parseInvite(value);
    if (invite) open(invite);
    else setError("Masukkan Meeting ID 10–11 digit atau link undangan.");
  }
  return (
    <Modal title="Gabung rapat" size="sm" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Meeting ID atau link undangan">
          {(id) => (
            <Input id={id} autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="123 4567 8901" />
          )}
        </Field>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit">Lanjut</Button>
      </form>
    </Modal>
  );
}
