import type { RecordingPartView } from "@/contracts";
import { formatDuration, formatSize } from "@/client/format";
import { msg, t, translate } from "@/client/i18n";

const STATUS = {
  recording: msg("Sedang merekam"),
  processing: msg("Sedang diproses"),
  failed: msg("Gagal disimpan"),
};

/** Pemutar dan tombol unduh untuk tiap bagian; bagian baru dimulai setiap kali rekaman dilanjutkan. */
export function RecordingParts({ recordingKey, parts }: { recordingKey: string; parts: RecordingPartView[] }) {
  return (
    <ul className="flex flex-col gap-4">
      {parts.map((part, index) => {
        const source = `/api/recordings/${recordingKey}/${part.id}`;
        return (
          <li key={part.id} data-testid="recording-part">
            {part.status === "ready" && (
              <video src={source} controls preload="metadata" className="aspect-video w-full rounded-lg bg-stage" />
            )}
            <p className="mt-2 flex items-center gap-3 text-sm text-muted">
              {parts.length > 1 && <span>{t("Bagian {number}", { number: index + 1 })}</span>}
              {part.status === "ready" ? (
                <>
                  <span className="tabular-nums">{formatDuration(part.durationMs)}</span>
                  <span>{formatSize(part.bytes)}</span>
                  <a href={`${source}?download`} download className="ml-auto font-medium text-brand-strong underline">
                    {t("Unduh")}
                  </a>
                </>
              ) : (
                <span className={part.status === "failed" ? "text-danger" : undefined}>{translate(STATUS[part.status])}</span>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
