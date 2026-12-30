"use client";

import { CalendarPlus, Check, Copy, Download } from "lucide-react";
import { useState } from "react";
import type { OwnedMeetingView } from "@/contracts";
import { keyFor } from "@/client/gateways/e2ee";
import { downloadCalendarFile, googleCalendarLink, invitationText } from "@/client/format";
import { t } from "@/client/i18n";
import { Button, Modal } from "@/client/ui";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="quiet"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? t("Tersalin") : label}
    </Button>
  );
}

export function InviteDialog({ meeting: owned, onClose }: { meeting: OwnedMeetingView; onClose(): void }) {
  const { e2ee } = owned.options;
  const meeting = { ...owned, e2ee, e2eeKey: e2ee ? keyFor(owned.code) : undefined };
  const { schedule } = meeting;
  return (
    <Modal title={t("Undangan rapat")} onClose={onClose}>
      <pre className="rounded-xl bg-paper p-4 font-sans text-sm break-words whitespace-pre-wrap">
        {invitationText(meeting)}
      </pre>
      <div className="mt-4 flex flex-wrap gap-2">
        <CopyButton text={invitationText(meeting)} label={t("Salin undangan")} />
        {schedule && (
          <>
            <a
              href={googleCalendarLink({ ...meeting, schedule })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-line px-4 text-sm font-medium hover:bg-paper"
            >
              <CalendarPlus className="size-4" /> Google Calendar
            </a>
            <Button variant="quiet" onClick={() => downloadCalendarFile({ ...meeting, schedule })}>
              <Download className="size-4" /> {t("File .ics")}
            </Button>
          </>
        )}
      </div>
      <p className="mt-5 text-sm text-muted">
        Host key: <span className="font-mono text-ink">{meeting.hostKey}</span>.{" "}
        {t("Berikan hanya kepada alternative host, supaya ia bisa memulai rapat lewat “Claim Host” saat Anda tidak ada.")}
      </p>
    </Modal>
  );
}
