"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SharedRecordingView } from "@/contracts";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { formatDateTime } from "@/client/format";
import { t, useLanguage } from "@/client/i18n";
import { RecordingParts } from "./recording-parts";

export default function SharedRecording() {
  const language = useLanguage();
  const { key } = useParams<{ key: string }>();
  const [recording, setRecording] = useState<SharedRecordingView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    meetingsApi
      .sharedRecording(key)
      .then((loaded) => active && setRecording(loaded))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [key]);
  useEffect(() => {
    document.title = `${t("Rekaman rapat")} - Asway Meeting`;
  }, [language]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-6 px-5 py-10">
      {error && (
        <p role="alert" className="text-muted">
          {error}
        </p>
      )}
      {!error && !recording && <p className="text-sm text-muted">{t("Memuat…")}</p>}
      {recording && (
        <>
          <header>
            <h1 className="text-2xl font-semibold">{recording.topic}</h1>
            <p className="mt-1 text-sm text-muted">{formatDateTime(recording.startedAt)}</p>
          </header>
          {recording.parts.length === 0 && (
            <p className="text-sm text-muted">{t("Rekaman masih diproses. Muat ulang halaman ini sebentar lagi.")}</p>
          )}
          <RecordingParts recordingKey={key} parts={recording.parts} />
        </>
      )}
    </main>
  );
}
