"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { OwnedMeetingView } from "@/contracts";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { t } from "@/client/i18n";
import { Button, Input, Modal } from "@/client/ui";

interface Row {
  name: string;
  /** Satu nama per baris, atau dipisah koma. */
  members: string;
}

const membersOf = (text: string) =>
  text
    .split(/[\n,;]/)
    .map((name) => name.trim())
    .filter(Boolean);

/** Membagi peserta ke breakout rooms sebelum rapat dimulai. */
export function PrepareRoomsDialog({ meeting, onClose }: { meeting: OwnedMeetingView; onClose(): void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    meetingsApi
      .preparation(meeting.code)
      .then(({ breakout }) => {
        if (active) setRows(breakout.map(({ name, members }) => ({ name, members: members.join("\n") })));
      })
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [meeting.code]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const breakout = rows!.map(({ name, members }, index) => ({
        name: name.trim() || `Room ${index + 1}`,
        members: membersOf(members),
      }));
      await meetingsApi.prepare(meeting.code, { breakout });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  const change = (index: number, changes: Partial<Row>) =>
    setRows((all) => all!.with(index, { ...all![index], ...changes }));

  return (
    <Modal
      title={t("Breakout rooms untuk {topic}", { topic: meeting.topic })}
      onClose={onClose}
      footer={
        <Button disabled={!rows || saving} onClick={() => void save()}>
          {saving ? t("Menyimpan…") : t("Simpan")}
        </Button>
      }
    >
      <p className="mb-4 text-sm text-muted">
        {t("Peserta ditempatkan bila nama yang mereka pakai saat masuk sama dengan nama di sini. Huruf besar dan kecil dianggap sama.")}
      </p>
      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}
      {!rows && !error && <p className="text-sm text-muted">{t("Memuat…")}</p>}
      <ul className="flex flex-col gap-3">
        {rows?.map((row, index) => (
          <li key={index} className="rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <Input
                aria-label={t("Nama room {number}", { number: index + 1 })}
                maxLength={32}
                value={row.name}
                onChange={(e) => change(index, { name: e.target.value })}
              />
              <button
                type="button"
                aria-label={t("Hapus room {number}", { number: index + 1 })}
                className="rounded-lg p-2 text-muted hover:bg-paper"
                onClick={() => setRows(rows.filter((_, i) => i !== index))}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            <textarea
              aria-label={t("Peserta room {number}", { number: index + 1 })}
              rows={3}
              placeholder={t("Satu nama per baris")}
              className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm"
              value={row.members}
              onChange={(e) => change(index, { members: e.target.value })}
            />
          </li>
        ))}
      </ul>
      {rows && rows.length < 50 && (
        <Button
          variant="ghost"
          className="mt-3"
          onClick={() => setRows([...rows, { name: `Room ${rows.length + 1}`, members: "" }])}
        >
          <Plus className="size-4" /> {t("Tambah room")}
        </Button>
      )}
    </Modal>
  );
}
