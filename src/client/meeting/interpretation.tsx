"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Interpreter } from "@/contracts";
import { t, translate } from "@/client/i18n";
import { LANGUAGES, languageLabel } from "@/client/languages";
import { Button, MenuDivider, MenuItem, MenuLabel, Modal, Select } from "@/client/ui";
import { useController, useMeeting, useView } from "./context";

export function InterpretationMenu() {
  const controller = useController();
  const { interpretation, participants, selfId } = useView();
  const { listenTo, muteOriginal } = useMeeting(({ listenTo, muteOriginal }) => ({ listenTo, muteOriginal }));
  const channel = participants.find((p) => p.id === selfId)?.channel;
  return (
    <>
      {interpretation.mine && (
        <>
          <MenuLabel>{t("Saya menerjemahkan ke")}</MenuLabel>
          {interpretation.mine.map((language) => (
            <MenuItem
              key={language}
              checked={channel === language}
              onClick={() => void controller.send({ name: "interpretation_channel", language })}
            >
              {languageLabel(language)}
            </MenuItem>
          ))}
          <MenuDivider />
        </>
      )}
      <MenuLabel>{t("Dengarkan dalam")}</MenuLabel>
      <MenuItem checked={listenTo === null} onClick={() => controller.listen({ listenTo: null })}>
        {t("Suara asli")}
      </MenuItem>
      {interpretation.languages.map((language) => (
        <MenuItem
          key={language}
          checked={listenTo === language}
          onClick={() => controller.listen({ listenTo: language })}
        >
          {languageLabel(language)}
        </MenuItem>
      ))}
      {listenTo && (
        <MenuItem checked={muteOriginal} onClick={() => controller.listen({ muteOriginal: !muteOriginal })}>
          {t("Matikan suara asli")}
        </MenuItem>
      )}
    </>
  );
}

export function InterpretationDialog({ onClose }: { onClose(): void }) {
  const controller = useController();
  const { interpretation, participants } = useView();
  const [rows, setRows] = useState<Interpreter[]>(interpretation.interpreters);
  const free = participants.filter((p) => !rows.some((row) => row.participantId === p.id));
  // Host jarang merangkap penerjemah, jadi peserta ditawarkan lebih dulu.
  const next = free.find((p) => p.role === "participant") ?? free[0];
  const change = (index: number, changes: Partial<Interpreter>) =>
    setRows((all) => all.with(index, { ...all[index], ...changes }));
  const submit = async (active: boolean) => {
    if (await controller.send({ name: "interpretation_set", active, interpreters: rows })) onClose();
  };
  const language = (index: number, side: 0 | 1) => (
    <Select
      aria-label={t("Bahasa {side} penerjemah {number}", { side: side + 1, number: index + 1 })}
      value={rows[index].languages[side]}
      onChange={(e) =>
        change(index, { languages: rows[index].languages.with(side, e.target.value) as [string, string] })
      }
    >
      {LANGUAGES.map(([value, label]) => (
        <option key={value} value={value}>
          {translate(label)}
        </option>
      ))}
    </Select>
  );
  return (
    <Modal
      title={t("Interpretasi bahasa")}
      size="lg"
      onClose={onClose}
      footer={
        interpretation.active ? (
          <>
            <Button variant="danger" className="mr-auto" onClick={() => void submit(false)}>
              {t("Akhiri interpretasi")}
            </Button>
            <Button disabled={rows.length === 0} onClick={() => void submit(true)}>
              {t("Simpan perubahan")}
            </Button>
          </>
        ) : (
          <Button disabled={rows.length === 0} onClick={() => void submit(true)}>
            {t("Mulai interpretasi")}
          </Button>
        )
      }
    >
      <p className="mb-4 text-sm text-muted">
        {t("Penerjemah hanya terdengar oleh orang yang memilih bahasanya. Suara asli mengecil di belakangnya.")}
      </p>
      <ul className="flex flex-col gap-3">
        {rows.map((row, index) => (
          <li key={index} className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2 max-sm:grid-cols-2">
            <Select
              aria-label={t("Penerjemah {number}||urutan", { number: index + 1 })}
              value={row.participantId}
              onChange={(e) => change(index, { participantId: e.target.value })}
            >
              {participants
                .filter((p) => p.id === row.participantId || free.includes(p))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </Select>
            {language(index, 0)}
            {language(index, 1)}
            <button
              type="button"
              aria-label={t("Hapus penerjemah {number}", { number: index + 1 })}
              className="rounded-lg p-2 text-muted hover:bg-paper"
              onClick={() => setRows(rows.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        className="mt-3"
        disabled={free.length === 0}
        onClick={() => setRows([...rows, { participantId: next.id, languages: ["id-ID", "en-US"] }])}
      >
        <Plus className="size-4" /> {t("Tambah penerjemah")}
      </Button>
    </Modal>
  );
}
