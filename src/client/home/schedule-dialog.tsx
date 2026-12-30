"use client";

import { type FormEvent, useId, useState } from "react";
import type { MeetingOptions, OwnedMeetingView, Recurrence } from "@/contracts";
import { rememberMeeting } from "@/client/gateways/identity";
import { ensureKey } from "@/client/gateways/e2ee";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { RECURRENCE_LABEL } from "@/client/format";
import { Button, Field, Input, Modal, Select, Toggle } from "@/client/ui";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const EARLY_JOIN = [
  { value: "any", label: "Kapan saja" },
  { value: "5", label: "5 menit sebelumnya" },
  { value: "10", label: "10 menit sebelumnya" },
  { value: "15", label: "15 menit sebelumnya" },
];

const pad = (n: number) => String(n).padStart(2, "0");
const dateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeValue = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function nextHalfHour() {
  const step = 30 * 60_000;
  return new Date(Math.ceil((Date.now() + 60_000) / step) * step);
}

const DEFAULTS: MeetingOptions = {
  waitingRoom: true,
  joinBeforeHost: false,
  joinBeforeHostMinutes: null,
  muteOnEntry: false,
  hostVideo: true,
  participantVideo: true,
  e2ee: false,
};

export function ScheduleDialog({
  meeting,
  defaultTopic,
  onClose,
  onSaved,
}: {
  meeting?: OwnedMeetingView;
  defaultTopic: string;
  onClose(): void;
  onSaved(meeting: OwnedMeetingView): void;
}) {
  const formId = useId();
  const [start] = useState(() =>
    meeting?.schedule ? new Date(meeting.schedule.startsAt) : nextHalfHour(),
  );
  const [topic, setTopic] = useState(meeting?.topic ?? defaultTopic);
  const [date, setDate] = useState(dateValue(start));
  const [time, setTime] = useState(timeValue(start));
  const [duration, setDuration] = useState(meeting?.schedule?.durationMinutes ?? 60);
  const [recurrence, setRecurrence] = useState<Recurrence>(meeting?.schedule?.recurrence ?? "none");
  const [passcode, setPasscode] = useState(meeting?.passcode ?? "");
  const [usePasscode, setUsePasscode] = useState(meeting ? meeting.passcode !== "" : true);
  const [options, setOptions] = useState(meeting?.options ?? DEFAULTS);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const change = (changes: Partial<MeetingOptions>) => setOptions((o) => ({ ...o, ...changes }));
  const scheduled = !meeting || meeting.schedule !== null;

  async function save(event: FormEvent) {
    event.preventDefault();
    const schedule = scheduled
      ? {
          startsAt: new Date(`${date}T${time}`).getTime(),
          durationMinutes: duration,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          recurrence,
        }
      : null;
    setSaving(true);
    setError("");
    try {
      if (meeting) {
        const chosen = usePasscode ? passcode : "";
        if (options.e2ee) ensureKey(meeting.code);
        onSaved(await meetingsApi.update(meeting.code, { topic, passcode: chosen, schedule, options }));
      } else {
        const created = await meetingsApi.create({
          kind: "scheduled",
          topic,
          // Kosong berarti server yang membuatkan.
          passcode: usePasscode ? passcode || undefined : "",
          schedule,
          options,
        });
        rememberMeeting({ code: created.meeting.code, ownerToken: created.ownerToken });
        if (options.e2ee) ensureKey(created.meeting.code);
        onSaved(created.meeting);
      }
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={meeting ? "Ubah rapat" : "Jadwalkan rapat"}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" form={formId} disabled={saving}>
            {saving ? "Menyimpan…" : "Simpan"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={save} className="flex flex-col gap-5">
        <Field label="Topik">
          {(id) => (
            <Input id={id} required maxLength={200} value={topic} onChange={(e) => setTopic(e.target.value)} />
          )}
        </Field>

        {scheduled && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tanggal">
              {(id) => (
                <Input id={id} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              )}
            </Field>
            <Field label="Jam mulai">
              {(id) => (
                <Input id={id} type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
              )}
            </Field>
            <Field label="Durasi">
              {(id) => (
                <Select id={id} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  {DURATIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes < 60 ? `${minutes} menit` : `${minutes / 60} jam`.replace(".", ",")}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Pengulangan">
              {(id) => (
                <Select
                  id={id}
                  value={recurrence}
                  onChange={(e) => setRecurrence(e.target.value as Recurrence)}
                >
                  {Object.entries(RECURRENCE_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        )}

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">Keamanan</legend>
          <Toggle
            label="Passcode"
            hint="Peserta yang memakai link undangan tidak perlu mengetiknya."
            checked={usePasscode}
            onChange={setUsePasscode}
          />
          {usePasscode && (
            <Input
              aria-label="Passcode"
              className="ml-7 max-w-52 font-mono"
              maxLength={10}
              pattern="[\w@*\-]+"
              title="Huruf, angka, atau @ * _ -"
              placeholder={meeting ? "" : "Dibuat otomatis"}
              required={Boolean(meeting)}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
            />
          )}
          <Toggle
            label="Waiting room"
            hint="Peserta menunggu sampai Anda mengizinkan masuk."
            checked={options.waitingRoom}
            onChange={(waitingRoom) => change({ waitingRoom })}
          />
          <Toggle
            label="Enkripsi ujung ke ujung"
            hint="Server tidak bisa membuka video dan suara. Chat tetap melewati server, dan live caption tidak tersedia."
            checked={options.e2ee}
            onChange={(e2ee) => change({ e2ee })}
          />
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">Saat masuk</legend>
          <Toggle
            label="Nyalakan video host"
            checked={options.hostVideo}
            onChange={(hostVideo) => change({ hostVideo })}
          />
          <Toggle
            label="Nyalakan video peserta"
            checked={options.participantVideo}
            onChange={(participantVideo) => change({ participantVideo })}
          />
          <Toggle
            label="Mute peserta saat masuk"
            checked={options.muteOnEntry}
            onChange={(muteOnEntry) => change({ muteOnEntry })}
          />
          <Toggle
            label="Izinkan masuk sebelum host"
            hint={options.waitingRoom ? "Dengan waiting room aktif, mereka tetap menunggu diizinkan." : undefined}
            checked={options.joinBeforeHost}
            onChange={(joinBeforeHost) => change({ joinBeforeHost })}
          />
          {options.joinBeforeHost && scheduled && (
            <Select
              aria-label="Seberapa awal"
              className="ml-7 max-w-60"
              value={options.joinBeforeHostMinutes ?? "any"}
              onChange={(e) =>
                change({
                  joinBeforeHostMinutes: e.target.value === "any" ? null : Number(e.target.value),
                })
              }
            >
              {EARLY_JOIN.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
