"use client";

import { CalendarPlus, Download } from "lucide-react";
import type { OwnedMeetingView } from "@/contracts";
import { keyFor } from "@/client/gateways/e2ee";
import { downloadCalendarFile, googleCalendarLink, invitationText } from "@/client/format";
import { t } from "@/client/i18n";
import { LinkButton, ShareInvite } from "@/client/invite/share-invite";
import { Button, Modal } from "@/client/ui";

export function InviteDialog({ meeting: owned, onClose }: { meeting: OwnedMeetingView; onClose(): void }) {
  const { e2ee } = owned.options;
  const meeting = { ...owned, e2ee, e2eeKey: e2ee ? keyFor(owned.code) : undefined };
  const { schedule } = meeting;
  return (
    <Modal title={t("Undangan rapat")} onClose={onClose}>
      <ShareInvite meeting={meeting}>
        {schedule && (
          <>
            <LinkButton href={googleCalendarLink({ ...meeting, schedule })}>
              <CalendarPlus className="size-4" /> Google Calendar
            </LinkButton>
            <Button variant="quiet" onClick={() => downloadCalendarFile({ ...meeting, schedule })}>
              <Download className="size-4" /> {t("File .ics")}
            </Button>
          </>
        )}
      </ShareInvite>
      <pre className="mt-5 rounded-xl bg-paper p-4 font-sans text-sm break-words whitespace-pre-wrap">
        {invitationText(meeting)}
      </pre>
      <p className="mt-5 text-sm text-muted">
        Host key: <span className="font-mono text-ink">{meeting.hostKey}</span>.{" "}
        {t("Berikan hanya kepada alternative host, supaya ia bisa memulai rapat lewat “Claim Host” saat Anda tidak ada.")}
      </p>
    </Modal>
  );
}
