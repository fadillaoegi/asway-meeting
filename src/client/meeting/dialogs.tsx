"use client";

import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import type { REPORT_REASONS } from "@/contracts";
import { formatCode, invitationText, inviteLink } from "@/client/format";
import { formatKey, securityCode } from "@/client/gateways/e2ee";
import { CopyButton } from "@/client/home/invite-dialog";
import { SettingsDialog } from "@/client/settings/settings-dialog";
import { Button, Field, Input, Modal, Select, Toggle } from "@/client/ui";
import { BreakoutDialog } from "./breakout";
import { TranscriptDialog } from "./captions";
import { useController, useMe, useMeeting, useView } from "./context";
import { InterpretationDialog } from "./interpretation";
import { PollsDialog } from "./polls";
import { StreamDialog } from "./recording";
import { ShareDialog } from "./share-dialog";

const REASONS: Record<(typeof REPORT_REASONS)[number], string> = {
  spam: "Spam",
  harassment: "Pelecehan atau ujaran kebencian",
  inappropriate: "Konten tidak pantas",
  impersonation: "Menyamar sebagai orang lain",
  other: "Lainnya",
};

export function RoomDialogs() {
  const controller = useController();
  const dialog = useMeeting((s) => s.dialog);
  const { participants } = useView();
  if (!dialog) return null;

  const close = () => controller.store.setState({ dialog: null });
  const target =
    "participantId" in dialog ? participants.find((p) => p.id === dialog.participantId) : undefined;

  switch (dialog.kind) {
    case "share":
      return <ShareDialog onClose={close} />;
    case "breakout":
      return <BreakoutDialog onClose={close} />;
    case "stream":
      return <StreamDialog onClose={close} />;
    case "polls":
      return <PollsDialog onClose={close} />;
    case "interpretation":
      return <InterpretationDialog onClose={close} />;
    case "transcript":
      return <TranscriptDialog onClose={close} />;
    case "settings":
      return <SettingsDialog initialTab={dialog.tab} onClose={close} />;
    case "info":
      return <InfoDialog onClose={close} />;
    case "assign-host":
      return <AssignHostDialog onClose={close} />;
    case "mute-all":
      return <MuteAllDialog onClose={close} />;
    case "report":
      return <ReportDialog target={target} onClose={close} />;
    case "suspend":
      return (
        <Confirm
          title="Suspend aktivitas peserta?"
          action="Suspend"
          onClose={close}
          onConfirm={() => controller.send({ name: "suspend_activities" })}
        >
          Semua mikrofon, video, dan share screen peserta dimatikan, chat dan reaksi dinonaktifkan, dan
          rapat dikunci. Anda bisa mengizinkannya lagi satu per satu lewat Host Tools.
        </Confirm>
      );
    case "remove":
      return target ? (
        <Confirm
          title={`Keluarkan ${target.name}?`}
          action="Keluarkan"
          onClose={close}
          onConfirm={() => controller.send({ name: "remove", participantId: target.id })}
        >
          Ia tidak bisa masuk lagi ke rapat ini.
        </Confirm>
      ) : null;
    case "rename":
      return target ? (
        <TextDialog
          title="Ganti nama"
          label="Nama baru"
          initial={target.name}
          maxLength={64}
          action="Simpan"
          onClose={close}
          onSubmit={(newName) =>
            controller.send({ name: "rename", participantId: target.id, newName })
          }
        />
      ) : null;
    case "claim-host":
      return (
        <TextDialog
          title="Claim host"
          label="Host key (6 digit)"
          maxLength={6}
          action="Claim"
          onClose={close}
          onSubmit={(hostKey) => controller.send({ name: "claim_host", hostKey })}
        />
      );
    case "message-waiting":
      return (
        <TextDialog
          title="Pesan ke waiting room"
          label="Pesan"
          maxLength={1000}
          action="Kirim"
          onClose={close}
          onSubmit={(text) => controller.send({ name: "message_waiting", text })}
        />
      );
  }
}

function Confirm({
  title,
  action,
  children,
  onClose,
  onConfirm,
}: {
  title: string;
  action: string;
  children: ReactNode;
  onClose(): void;
  onConfirm(): Promise<boolean>;
}) {
  return (
    <Modal
      title={title}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button variant="danger" onClick={() => (onClose(), void onConfirm())}>
            {action}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">{children}</p>
    </Modal>
  );
}

function TextDialog({
  title,
  label,
  initial = "",
  maxLength,
  action,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  initial?: string;
  maxLength: number;
  action: string;
  onClose(): void;
  onSubmit(value: string): Promise<boolean>;
}) {
  const formId = useId();
  const [value, setValue] = useState(initial);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await onSubmit(value.trim())) onClose();
  }
  return (
    <Modal
      title={title}
      size="sm"
      onClose={onClose}
      footer={
        <Button type="submit" form={formId} disabled={!value.trim()}>
          {action}
        </Button>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Field label={label}>
          {(id) => (
            <Input id={id} autoFocus maxLength={maxLength} value={value} onChange={(e) => setValue(e.target.value)} />
          )}
        </Field>
      </form>
    </Modal>
  );
}

function useSecurityCode(key: string) {
  const [code, setCode] = useState("");
  useEffect(() => {
    let active = true;
    if (key) void securityCode(key).then((value) => active && setCode(value));
    return () => {
      active = false;
    };
  }, [key]);
  return code;
}

function InfoDialog({ onClose }: { onClose(): void }) {
  const { topic, code, passcode, hostKey, hostName, e2ee } = useView();
  const e2eeKey = useMeeting((s) => s.e2eeKey);
  const security = useSecurityCode(e2ee ? e2eeKey : "");
  const rows = [
    ["Meeting ID", formatCode(code)],
    ["Passcode", passcode || "Tidak ada"],
    ["Host", hostName ?? "Belum ada"],
    ...(hostKey ? [["Host key", hostKey]] : []),
    ["Enkripsi", e2ee ? "Ujung ke ujung untuk video, suara, dan share screen" : "Antara perangkat dan server"],
    ...(e2ee
      ? [
          ["Kunci enkripsi", formatKey(e2eeKey)],
          ["Kode keamanan", security],
        ]
      : []),
  ];
  return (
    <Modal title={topic} onClose={onClose}>
      <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="break-all">{value}</dd>
          </div>
        ))}
      </dl>
      {e2ee && (
        <p className="mb-5 text-sm text-muted">
          Bacakan kode keamanan kepada peserta lain. Bila angkanya sama, kunci Anda sama. Chat, reaksi, dan
          whiteboard tetap melewati server.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <CopyButton text={inviteLink(code, passcode, e2ee ? e2eeKey : "")} label="Salin link" />
        <CopyButton
          text={invitationText({ topic, code, passcode, e2ee, e2eeKey: e2ee ? e2eeKey : undefined })}
          label="Salin undangan"
        />
      </div>
    </Modal>
  );
}

function AssignHostDialog({ onClose }: { onClose(): void }) {
  const controller = useController();
  const me = useMe();
  const { participants } = useView();
  const others = participants.filter((p) => p.id !== me.id);
  const [chosen, setChosen] = useState(others.find((p) => p.role === "cohost")?.id ?? others[0]?.id);
  return (
    <Modal
      title="Pilih host baru"
      size="sm"
      onClose={onClose}
      footer={
        <Button variant="danger" onClick={() => controller.leave(chosen)}>
          Serahkan dan keluar
        </Button>
      }
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-3 text-sm text-muted">Rapat tetap berjalan setelah Anda keluar.</legend>
        {others.map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-paper">
            <input
              type="radio"
              name="new-host"
              className="accent-brand"
              checked={chosen === p.id}
              onChange={() => setChosen(p.id)}
            />
            {p.name}
          </label>
        ))}
      </fieldset>
    </Modal>
  );
}

function MuteAllDialog({ onClose }: { onClose(): void }) {
  const controller = useController();
  const { settings } = useView();
  const [allowUnmute, setAllowUnmute] = useState(settings.allowUnmute);
  return (
    <Modal
      title="Mute semua peserta?"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Batal
          </Button>
          <Button onClick={() => (onClose(), void controller.send({ name: "mute_all", allowUnmute }))}>
            Mute all
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-muted">Peserta saat ini dan yang baru masuk akan di-mute.</p>
      <Toggle label="Izinkan peserta unmute sendiri" checked={allowUnmute} onChange={setAllowUnmute} />
    </Modal>
  );
}

function ReportDialog({ target, onClose }: { target?: { id: string; name: string }; onClose(): void }) {
  const controller = useController();
  const formId = useId();
  const [reason, setReason] = useState<keyof typeof REASONS>("spam");
  const [detail, setDetail] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await controller.send({ name: "report", participantId: target?.id, reason, detail })) {
      controller.toast("Laporan terkirim");
      onClose();
    }
  }
  return (
    <Modal
      title={target ? `Laporkan ${target.name}` : "Laporkan masalah"}
      size="sm"
      onClose={onClose}
      footer={
        <Button type="submit" form={formId}>
          Kirim laporan
        </Button>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Alasan">
          {(id) => (
            <Select id={id} value={reason} onChange={(e) => setReason(e.target.value as keyof typeof REASONS)}>
              {Object.entries(REASONS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Keterangan (opsional)">
          {(id) => (
            <textarea
              id={id}
              rows={4}
              maxLength={2000}
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              className="w-full rounded-lg border border-line p-3 text-sm"
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
