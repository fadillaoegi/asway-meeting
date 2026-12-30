"use client";

import { DoorOpen, LifeBuoy, LogOut, Pencil, Plus, Trash2, Users } from "lucide-react";
import { type FormEvent, useState } from "react";
import type { BreakoutMode, BreakoutOptions, BreakoutPerson, BreakoutRoom } from "@/contracts";
import { formatDuration } from "@/client/format";
import { useNow } from "@/client/hooks";
import { msg, t, translate } from "@/client/i18n";
import { Button, Field, Input, Modal, Select, Toggle } from "@/client/ui";
import { useController, useMe, useMeeting, useView } from "./context";

const PREPARED = {
  value: "prepared" as const,
  label: msg("Pakai susunan yang disiapkan"),
  hint: msg("Peserta ditempatkan menurut namanya, termasuk yang masuk belakangan."),
};
const MODES: { value: BreakoutMode; label: string; hint: string }[] = [
  { value: "auto", label: msg("Bagi otomatis"), hint: msg("Peserta dibagi acak dan merata.") },
  { value: "manual", label: msg("Atur sendiri"), hint: msg("Anda menempatkan peserta satu per satu.") },
  { value: "choose", label: msg("Peserta memilih"), hint: msg("Peserta bebas masuk dan berpindah room.") },
];

export function BreakoutDialog({ onClose }: { onClose(): void }) {
  const me = useMe();
  const { breakout } = useView();
  if (!me.isPrivileged) return <ChooseRoom onClose={onClose} />;
  return breakout.status === "none" ? <Create onClose={onClose} /> : <Manage onClose={onClose} />;
}

function Create({ onClose }: { onClose(): void }) {
  const controller = useController();
  const { breakout } = useView();
  const others = breakout.people.filter((p) => !p.isHost).length;
  const [count, setCount] = useState(Math.max(1, Math.min(50, Math.ceil(others / 4))));
  const [mode, setMode] = useState<BreakoutMode>(breakout.prepared ? "prepared" : "auto");
  const modes = breakout.prepared ? [PREPARED, ...MODES] : MODES;
  const valid = mode === "prepared" || (Number.isInteger(count) && count >= 1 && count <= 50);
  return (
    <Modal
      title={t("Buat breakout rooms")}
      onClose={onClose}
      footer={
        <Button disabled={!valid} onClick={() => void controller.send({
              name: "breakout_create",
              count: mode === "prepared" ? breakout.prepared : count,
              mode,
            })}>
          {t("Buat")}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {mode !== "prepared" && (
          <Field label={t("Jumlah room")} hint={t("{count} peserta bisa ditempatkan. Maksimal 50 room.", { count: others })}>
            {(id) => (
              <Input
                id={id}
                type="number"
                min={1}
                max={50}
                className="max-w-28"
                value={Number.isNaN(count) ? "" : count}
                onChange={(e) => setCount(e.target.valueAsNumber)}
              />
            )}
          </Field>
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t("Cara menempatkan peserta")}</legend>
          {modes.map(({ value, label, hint }) => (
            <label key={value} className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="radio"
                name="breakout-mode"
                className="mt-0.5 size-4 accent-brand"
                checked={mode === value}
                onChange={() => setMode(value)}
              />
              <span>
                {translate(label)}
                <span className="block text-xs text-muted">{translate(hint)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </Modal>
  );
}

function Manage({ onClose }: { onClose(): void }) {
  const controller = useController();
  const { breakout } = useView();
  const { status, rooms, people, current } = breakout;
  const [recreating, setRecreating] = useState(false);
  const open = status === "open";
  const draft = status === "draft";
  const unassigned = people.filter((p) => !p.isHost && !p.assignedTo && !p.room);

  if (recreating && draft) return <Create onClose={() => setRecreating(false)} />;
  return (
    <Modal
      title={draft ? t("Breakout rooms (belum dibuka)") : "Breakout rooms"}
      size="lg"
      onClose={onClose}
      footer={
        <>
          {draft && (
            <Button variant="quiet" className="mr-auto" onClick={() => setRecreating(true)}>
              {t("Buat ulang")}
            </Button>
          )}
          {!draft && current && (
            <Button variant="quiet" className="mr-auto" onClick={() => void controller.send({ name: "breakout_return" })}>
              {t("Ke ruang utama")}
            </Button>
          )}
          {draft ? (
            <Button disabled={rooms.length === 0} onClick={() => void controller.send({ name: "breakout_open" })}>
              {t("Buka semua room")}
            </Button>
          ) : (
            <Button variant="danger" disabled={!open} onClick={() => void controller.send({ name: "breakout_close" })}>
              {open ? t("Tutup semua room") : t("Sedang ditutup…")}
            </Button>
          )}
        </>
      }
    >
      {open && <Broadcast />}
      <ul className="flex flex-col gap-3">
        {rooms.map((room) => (
          <RoomCard key={room.id} room={room} />
        ))}
      </ul>
      {status !== "closing" && (
        <Button
          variant="ghost"
          className="mt-3"
          disabled={rooms.length >= 50}
          onClick={() => void controller.send({ name: "breakout_room", edit: { op: "add" } })}
        >
          <Plus className="size-4" /> {t("Tambah room")}
        </Button>
      )}
      {unassigned.length > 0 && (
        <section className="mt-5" data-testid="unassigned">
          <h3 className="mb-1 text-sm font-medium">{t("Belum ditempatkan ({count})", { count: unassigned.length })}</h3>
          <ul>
            {unassigned.map((p) => (
              <Person key={p.id} person={p} />
            ))}
          </ul>
        </section>
      )}
      <Options />
    </Modal>
  );
}

function RoomCard({ room }: { room: BreakoutRoom }) {
  const controller = useController();
  const { breakout } = useView();
  const [renaming, setRenaming] = useState(false);
  const active = breakout.status !== "draft";
  const members = breakout.people.filter((p) => p.room === room.id || (!p.room && p.assignedTo === room.id));
  const rename = (name: string) => {
    setRenaming(false);
    if (name.trim() && name !== room.name) {
      void controller.send({ name: "breakout_room", edit: { op: "rename", roomId: room.id, name } });
    }
  };
  return (
    <li data-testid="breakout-room" className="rounded-xl border border-line p-3">
      <div className="flex min-h-9 items-center gap-1">
        {renaming ? (
          <Input
            autoFocus
            aria-label={t("Nama room")}
            maxLength={32}
            defaultValue={room.name}
            className="max-w-60"
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        ) : (
          <h3 className="text-sm font-medium">
            {room.name} <span className="font-normal text-muted">({members.length})</span>
          </h3>
        )}
        <button
          type="button"
          aria-label={t("Ganti nama {name}", { name: room.name })}
          className="rounded-lg p-2 text-muted hover:bg-paper"
          onClick={() => setRenaming(true)}
        >
          <Pencil className="size-3.5" />
        </button>
        {!active && (
          <button
            type="button"
            aria-label={t("Hapus {name}", { name: room.name })}
            className="rounded-lg p-2 text-muted hover:bg-paper"
            onClick={() =>
              void controller.send({ name: "breakout_room", edit: { op: "remove", roomId: room.id } })
            }
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
        {breakout.status === "open" && breakout.current?.id !== room.id && (
          <Button
            variant="quiet"
            className="ml-auto h-8"
            onClick={() => void controller.send({ name: "breakout_join", roomId: room.id })}
          >
            {t("Masuk")}
          </Button>
        )}
      </div>
      {members.length > 0 && (
        <ul className="mt-1">
          {members.map((p) => (
            <Person key={p.id} person={p} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Person({ person: p }: { person: BreakoutPerson }) {
  const controller = useController();
  const { breakout } = useView();
  const waiting = breakout.status !== "draft" && p.assignedTo && !p.room;
  return (
    <li className="flex items-center gap-3 py-1 text-sm">
      <span className="min-w-0 flex-1 truncate">
        {p.name}
        {p.isHost && <span className="text-muted"> (Host)</span>}
        {waiting && <span className="text-muted"> {t("belum masuk")}</span>}
      </span>
      {!p.isHost && (
        <div className="w-40 shrink-0">
          <Select
            aria-label={t("Room untuk {name}", { name: p.name })}
            disabled={breakout.status === "closing"}
            value={p.room ?? p.assignedTo ?? ""}
            onChange={(e) =>
              void controller.send({
                name: "breakout_assign",
                participantId: p.id,
                roomId: e.target.value || null,
              })
            }
          >
            <option value="">{t("Ruang utama")}</option>
            {breakout.rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </Select>
        </div>
      )}
    </li>
  );
}

function Broadcast() {
  const controller = useController();
  const [text, setText] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await controller.send({ name: "breakout_broadcast", text: text.trim() })) setText("");
  }
  return (
    <form onSubmit={submit} className="mb-4 flex gap-2">
      <Input
        aria-label={t("Pesan ke semua room")}
        placeholder={t("Pesan ke semua room")}
        maxLength={1000}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Button type="submit" variant="quiet" disabled={!text.trim()}>
        {t("Kirim")}
      </Button>
    </form>
  );
}

function Options() {
  const controller = useController();
  const { options, status } = useView().breakout;
  const change = (changes: Partial<BreakoutOptions>) =>
    void controller.send({ name: "breakout_options", changes });
  return (
    <details className="mt-5 rounded-xl border border-line px-4 py-3">
      <summary className="text-sm font-medium">{t("Opsi")}</summary>
      <div className="mt-4 flex flex-col gap-4">
        <Toggle
          label={t("Peserta boleh memilih room")}
          checked={options.allowChoose}
          onChange={(allowChoose) => change({ allowChoose })}
        />
        <Toggle
          label={t("Peserta boleh kembali ke ruang utama kapan saja")}
          checked={options.allowReturn}
          onChange={(allowReturn) => change({ allowReturn })}
        />
        <Toggle
          label={t("Pindahkan peserta otomatis")}
          hint={t("Tanpa ini, peserta menerima undangan untuk masuk.")}
          checked={options.autoMove}
          onChange={(autoMove) => change({ autoMove })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Tutup otomatis setelah")} hint={status === "open" ? t("Berlaku saat dibuka lagi.") : undefined}>
            {(id) => (
              <Select
                id={id}
                value={options.durationMinutes ?? ""}
                onChange={(e) => change({ durationMinutes: Number(e.target.value) || null })}
              >
                <option value="">{t("Tidak otomatis")}</option>
                {[1, 5, 10, 15, 20, 30, 45, 60].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {t("{count} menit", { count: minutes })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("Hitung mundur sebelum ditutup")}>
            {(id) => (
              <Select
                id={id}
                value={options.countdownSeconds}
                onChange={(e) => change({ countdownSeconds: Number(e.target.value) })}
              >
                {[0, 10, 15, 30, 60, 120].map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds === 0 ? t("Langsung tutup") : t("{count} detik", { count: seconds })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </div>
    </details>
  );
}

function ChooseRoom({ onClose }: { onClose(): void }) {
  const controller = useController();
  const { rooms, people, current, assigned, status } = useView().breakout;
  const listed = rooms.length > 0 ? rooms : assigned ? [assigned] : [];
  return (
    <Modal title="Breakout rooms" onClose={onClose}>
      {listed.length === 0 && <p className="text-sm text-muted">{t("Belum ada room untuk Anda.")}</p>}
      <ul className="flex flex-col gap-2">
        {listed.map((room) => {
          const inside = people.filter((p) => p.room === room.id);
          return (
            <li key={room.id} className="flex items-center gap-3 rounded-xl border border-line p-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{room.name}</p>
                {inside.length > 0 && <p className="truncate text-muted">{inside.map((p) => p.name).join(", ")}</p>}
              </div>
              {current?.id === room.id ? (
                <span className="text-sm text-muted">{t("Anda di sini")}</span>
              ) : (
                <Button
                  variant="quiet"
                  className="h-9"
                  disabled={status !== "open"}
                  onClick={async () => {
                    if (await controller.send({ name: "breakout_join", roomId: room.id })) onClose();
                  }}
                >
                  {t("Masuk")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

/** Undangan masuk room untuk peserta, dan permintaan bantuan untuk host. */
export function BreakoutPrompts() {
  const controller = useController();
  const { breakout } = useView();
  const { invite, help } = useMeeting((s) => ({ invite: s.breakoutInvite, help: s.breakoutHelp }));

  const prompt = (title: string, body: string, roomId: string, dismiss: () => void) => (
    <Modal
      key={title}
      title={title}
      size="sm"
      onClose={dismiss}
      footer={
        <>
          <Button variant="quiet" onClick={dismiss}>
            {t("Nanti saja")}
          </Button>
          <Button onClick={() => (dismiss(), void controller.send({ name: "breakout_join", roomId }))}>
            {t("Masuk room")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">{body}</p>
    </Modal>
  );

  if (invite && breakout.assigned) {
    return prompt(
      t("Host mengundang Anda ke {name}", { name: breakout.assigned.name }),
      t("Mic dan kamera Anda ikut pindah. Chat dan video di sana hanya terlihat oleh anggota room."),
      invite,
      () => controller.store.setState({ breakoutInvite: null }),
    );
  }
  if (help && breakout.status === "open" && breakout.current?.id !== help.roomId) {
    return prompt(t("{name} minta bantuan", { name: help.name }), t("Ia sedang berada di {room}.", { room: help.roomName }), help.roomId, () =>
      controller.store.setState({ breakoutHelp: null }),
    );
  }
  return null;
}

/** Baris status selama breakout rooms berjalan. */
export function BreakoutBar() {
  const controller = useController();
  const me = useMe();
  const { breakout } = useView();
  const offset = useMeeting((s) => s.clockOffset);
  const now = useNow() + offset;
  const { status, current, assigned, rooms, options, endsAt, closesAt } = breakout;
  if (status !== "open" && status !== "closing") return null;
  if (!current && !me.isPrivileged && !assigned && rooms.length === 0) return null;

  const deadline = closesAt ?? endsAt;
  const button =
    "inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 hover:bg-white/20 [&_svg]:size-3.5";
  return (
    <div
      data-testid="breakout-bar"
      className="on-dark mx-2 mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-tile px-3 py-1.5 text-xs"
    >
      <span className="flex items-center gap-1.5 font-medium">
        <Users className="size-4 text-[#7fd6c8]" /> {current?.name ?? t("Ruang utama")}
      </span>
      {deadline && (
        <span className={closesAt ? "text-[#f2c14b] tabular-nums" : "text-fog tabular-nums"}>
          {closesAt
            ? t("Semua kembali ke ruang utama dalam {time}", { time: formatDuration(deadline - now) })
            : t("Room ditutup dalam {time}", { time: formatDuration(deadline - now) })}
        </span>
      )}
      <span className="ml-auto flex gap-2">
        {current && !me.isPrivileged && status === "open" && (
          <button
            type="button"
            className={button}
            onClick={async () => {
              if (await controller.send({ name: "breakout_help" })) controller.toast(t("Host sudah diberi tahu"));
            }}
          >
            <LifeBuoy /> {t("Minta bantuan")}
          </button>
        )}
        {!current && status === "open" && !me.isPrivileged && (
          <button
            type="button"
            className={button}
            onClick={() => controller.store.setState({ dialog: { kind: "breakout" } })}
          >
            <DoorOpen /> {t("Masuk room")}
          </button>
        )}
        {current && (options.allowReturn || me.isPrivileged || status === "closing") && (
          <button
            type="button"
            className={button}
            onClick={() => void controller.send({ name: "breakout_return" })}
          >
            <LogOut /> {t("Kembali ke ruang utama")}
          </button>
        )}
      </span>
    </div>
  );
}
