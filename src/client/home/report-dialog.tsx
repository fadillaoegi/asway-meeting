"use client";

import { useEffect, useState } from "react";
import type { MeetingReport, OwnedMeetingView } from "@/contracts";
import { meetingsApi } from "@/client/gateways/meetings-api";
import { downloadCsv, fileStamp, formatDateTime, formatTime } from "@/client/format";
import { t, translate } from "@/client/i18n";
import { Button, Modal } from "@/client/ui";

const minutes = (from: number, to: number) => Math.max(1, Math.round((to - from) / 60_000));

function saveAttendance(report: MeetingReport) {
  downloadCsv(`${t("Kehadiran {topic} {date}", { topic: report.topic, date: fileStamp(report.startedAt) })}.csv`, [
    [t("Nama"), "Host", t("Masuk||waktu"), t("Keluar||waktu"), t("Durasi (menit)")],
    ...report.attendance.map((entry) => {
      const left = entry.leftAt ?? report.endedAt;
      return [
        entry.name,
        entry.isHost ? t("Ya") : t("Tidak"),
        fileStamp(entry.joinedAt),
        fileStamp(left),
        minutes(entry.joinedAt, left),
      ];
    }),
  ]);
}

function savePolls(report: MeetingReport) {
  downloadCsv(`${t("Polling {topic} {date}", { topic: report.topic, date: fileStamp(report.startedAt) })}.csv`, [
    [t("Polling||satuan"), t("Nama"), t("Pertanyaan"), t("Jawaban")],
    ...report.polls.flatMap((poll) =>
      poll.responses.flatMap((response) =>
        poll.questions.map((question) => {
          const answer = response.answers[question.id];
          const text = Array.isArray(answer) ? answer.map((i) => question.options[i]).join("; ") : answer;
          return [poll.title, translate(response.name), question.text, text ?? ""];
        }),
      ),
    ),
  ]);
}

export function ReportDialog({ meeting, onClose }: { meeting: OwnedMeetingView; onClose(): void }) {
  const [reports, setReports] = useState<MeetingReport[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    meetingsApi
      .reports(meeting.code)
      .then((loaded) => active && setReports(loaded))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [meeting.code]);

  return (
    <Modal title={t("Laporan {topic}", { topic: meeting.topic })} size="lg" onClose={onClose}>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {!error && !reports && <p className="text-sm text-muted">{t("Memuat…")}</p>}
      {reports?.length === 0 && (
        <p className="text-sm text-muted">{t("Laporan muncul di sini setelah rapat berakhir.")}</p>
      )}
      <ul className="flex flex-col gap-6">
        {reports?.map((report) => (
          <li key={report.id} data-testid="report">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm font-medium">
                {formatDateTime(report.startedAt)}
                <span className="block font-normal text-muted">
                  {t("{count} menit", { count: minutes(report.startedAt, report.endedAt) })},{" "}
                  {t("{count} kehadiran", { count: report.attendance.length })}
                </span>
              </p>
              <Button variant="quiet" className="h-9" onClick={() => saveAttendance(report)}>
                {t("Unduh kehadiran")}
              </Button>
              {report.polls.length > 0 && (
                <Button variant="quiet" className="h-9" onClick={() => savePolls(report)}>
                  {t("Unduh polling")}
                </Button>
              )}
            </div>
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 font-normal">{t("Nama")}</th>
                  <th className="font-normal">{t("Masuk||waktu")}</th>
                  <th className="font-normal">{t("Keluar||waktu")}</th>
                </tr>
              </thead>
              <tbody>
                {report.attendance.map((entry, index) => (
                  <tr key={index} className="border-t border-line">
                    <td className="py-1.5 break-words">
                      {entry.name}
                      {entry.isHost && <span className="text-muted"> (Host)</span>}
                    </td>
                    <td className="tabular-nums">{formatTime(entry.joinedAt)}</td>
                    <td className="tabular-nums">{formatTime(entry.leftAt ?? report.endedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
