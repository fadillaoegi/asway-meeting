"use client";

import { downloadText, fileStamp, formatTime } from "@/client/format";
import { supportsTranslation } from "@/client/gateways/translator";
import { useNow } from "@/client/hooks";
import { t } from "@/client/i18n";
import { LANGUAGES } from "@/client/languages";
import { usePreferences } from "@/client/preferences";
import { Button, MenuDivider, MenuItem, Modal } from "@/client/ui";
import { useController, useMe, useMeeting, useView } from "./context";
import type { CaptionLine } from "./store";

const VISIBLE_MS = 6000;
const textFor = (line: CaptionLine, language: string) =>
  line.translated?.language === language ? line.translated.text : line.text;

export function CaptionsOverlay() {
  const { settings } = useView();
  const { showCaptions: show, captionTranslation: translation } = usePreferences();
  const captions = useMeeting((s) => s.captions);
  const now = useNow();
  if (!settings.captions || !show) return null;
  const recent = captions.slice(-2).filter((c) => now - c.at < VISIBLE_MS);
  if (recent.length === 0) return null;
  return (
    <div
      data-testid="captions"
      className="pointer-events-none absolute inset-x-4 bottom-4 z-10 flex flex-col items-center gap-1 text-center"
    >
      {recent.map((c) => (
        <p key={c.id} className="max-w-3xl rounded-lg bg-black/80 px-3 py-1.5 text-base text-pretty">
          <span className="text-[#7fd6c8]">{c.name}:</span> {textFor(c, translation)}
        </p>
      ))}
    </div>
  );
}

function LanguageChoice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [value: string, label: string][];
  onChange(value: string): void;
}) {
  const current = options.find(([option]) => option === value)?.[1] ?? t("Butuh Chrome di komputer");
  return (
    <details>
      <summary className="rounded-lg px-3 py-2 hover:bg-white/10">
        {label}: <span className="text-fog">{current}</span>
      </summary>
      {options.map(([option, name]) => (
        <MenuItem key={option} checked={option === value} onClick={() => onChange(option)}>
          {name}
        </MenuItem>
      ))}
    </details>
  );
}

export function CaptionsMenu({ close }: { close(): void }) {
  const controller = useController();
  const me = useMe();
  const { settings } = useView();
  const { showCaptions, transcribeMe, captionLanguage, captionTranslation, set } = usePreferences();
  return (
    <>
      {me.isPrivileged ? (
        <MenuItem
          checked={settings.captions}
          onClick={() =>
            void controller.send({ name: "update_settings", changes: { captions: !settings.captions } })
          }
        >
          {t("Aktifkan live caption untuk semua")}
        </MenuItem>
      ) : (
        !settings.captions && <p className="px-3 py-2 text-fog">{t("Host belum mengaktifkan live caption.")}</p>
      )}
      <MenuItem checked={showCaptions} onClick={() => set({ showCaptions: !showCaptions })}>
        {t("Tampilkan caption di layar saya")}
      </MenuItem>
      <MenuItem checked={transcribeMe} onClick={() => set({ transcribeMe: !transcribeMe })}>
        {t("Ubah ucapan saya menjadi teks")}
      </MenuItem>
      <MenuItem
        onClick={() => {
          close();
          controller.store.setState({ dialog: { kind: "transcript" } });
        }}
      >
        {t("Lihat transkrip")}
      </MenuItem>
      <MenuDivider />
      <LanguageChoice
        label={t("Terjemahkan caption ke")}
        value={captionTranslation}
        options={supportsTranslation() ? [["", t("Tidak diterjemahkan")], ...LANGUAGES] : []}
        onChange={(language) => controller.translateCaptions(language)}
      />
      <LanguageChoice
        label={t("Bahasa yang saya ucapkan")}
        value={captionLanguage}
        options={LANGUAGES}
        onChange={(language) => set({ captionLanguage: language })}
      />
    </>
  );
}

const asText = (lines: CaptionLine[]) =>
  lines.map(
    (c) =>
      `[${formatTime(c.at)}] ${c.name}: ${c.text}${c.translated ? ` (${c.translated.text})` : ""}`,
  ).join("\n");

export function TranscriptDialog({ onClose }: { onClose(): void }) {
  const { topic } = useView();
  const captions = useMeeting((s) => s.captions);
  return (
    <Modal
      title={t("Transkrip")}
      size="lg"
      onClose={onClose}
      footer={
        <Button
          disabled={captions.length === 0}
          onClick={() =>
            downloadText(`${t("Transkrip {topic} {date}", { topic, date: fileStamp(Date.now()) })}.txt`, "text/plain", asText(captions))
          }
        >
          {t("Simpan transkrip")}
        </Button>
      }
    >
      {captions.length === 0 ? (
        <p className="text-sm text-muted">{t("Ucapan akan tercatat di sini selama live caption aktif.")}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {captions.map((c) => (
            <li key={`${c.participantId}${c.id}`}>
              <span className="mr-2 text-xs text-muted tabular-nums">{formatTime(c.at)}</span>
              <span className="font-medium">{c.name}:</span> {c.text}
              {c.translated && <span className="block text-muted">{c.translated.text}</span>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
