"use client";

import { useCallback, useEffect, useState } from "react";
import type { OwnedMeetingView, RecordingView } from "@/contracts";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { formatDateTime } from "@/client/format";
import { t } from "@/client/i18n";
import { Button, Modal } from "@/client/ui";
import { RecordingParts } from "./recording-parts";

const REFRESH_MS = 3000;

const shareLink = (key: string) => new URL(`/r/${key}`, window.location.origin).toString();

export function RecordingsDialog({ meeting, onClose }: { meeting: OwnedMeetingView; onClose(): void }) {
  const [recordings, setRecordings] = useState<RecordingView[] | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    try {
      setRecordings(await meetingsApi.recordings(meeting.code));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [meeting.code]);

  const busy = recordings?.some(({ parts }) =>
    parts.some(({ status }) => status === "recording" || status === "processing"),
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hanya diisi setelah server menjawab
    void load();
    if (!busy) return;
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, busy]);

  async function act(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  }

  async function copy(key: string) {
    await navigator.clipboard.writeText(shareLink(key)).catch(() => undefined);
    setCopied(key);
  }

  return (
    <Modal title={t("Rekaman cloud {topic}", { topic: meeting.topic })} size="lg" onClose={onClose}>
      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}
      {!error && !recordings && <p className="text-sm text-muted">{t("Memuat…")}</p>}
      {recordings?.length === 0 && (
        <p className="text-sm text-muted">
          {t("Belum ada rekaman. Di dalam rapat, host bisa memilih Record lalu “Rekam ke cloud”.")}
        </p>
      )}
      <ul className="flex flex-col gap-8">
        {recordings?.map((recording) => (
          <li key={recording.id} data-testid="cloud-recording" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm font-medium">{formatDateTime(recording.startedAt)}</p>
              <Button
                variant="quiet"
                className="h-9"
                onClick={() =>
                  void act(() => meetingsApi.shareRecording(meeting.code, recording.id, !recording.shareKey))
                }
              >
                {recording.shareKey ? t("Berhenti membagikan") : t("Bagikan")}
              </Button>
              <Button
                variant="ghost"
                className="h-9 text-danger"
                onClick={() => {
                  if (!window.confirm(t("Hapus rekaman ini? File videonya tidak bisa dikembalikan."))) return;
                  void act(() => meetingsApi.deleteRecording(meeting.code, recording.id));
                }}
              >
                {t("Hapus")}
              </Button>
            </div>
            {recording.shareKey && (
              <div className="flex items-center gap-2 rounded-lg bg-paper p-2 pl-3 text-sm">
                <span className="min-w-0 flex-1 truncate" data-testid="share-link">
                  {shareLink(recording.shareKey)}
                </span>
                <Button variant="quiet" className="h-8" onClick={() => void copy(recording.shareKey!)}>
                  {copied === recording.shareKey ? t("Tersalin") : t("Salin link")}
                </Button>
              </div>
            )}
            {recording.shareKey && (
              <p className="text-xs text-muted">{t("Siapa pun yang punya link ini bisa menonton dan mengunduhnya.")}</p>
            )}
            <RecordingParts recordingKey={recording.key} parts={recording.parts} />
          </li>
        ))}
      </ul>
    </Modal>
  );
}
