import type { Schedule } from "@/contracts";
import { formatKey, isKey, normalizeKey } from "@/client/gateways/e2ee";
import { currentLocale, msg, t, translate } from "@/client/i18n";

export function formatCode(code: string): string {
  return code.length === 10
    ? code.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3")
    : code.replace(/(\d{3})(\d{4})(\d{4})/, "$1 $2 $3");
}

export function inviteLink(code: string, passcode: string, e2eeKey = ""): string {
  const url = new URL(`/j/${code}`, window.location.origin);
  if (passcode) url.searchParams.set("pwd", passcode);
  // Bagian setelah # tidak pernah dikirim browser ke server.
  if (e2eeKey) url.hash = `key=${e2eeKey}`;
  return url.toString();
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const parts = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return parts
    .slice(parts[0] ? 0 : 1)
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** Selalu 24 jam, juga dalam bahasa Inggris. `h23` membuat tengah malam tertulis 00, bukan 24. */
const CLOCK = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

export function formatTime(epoch: number): string {
  return new Date(epoch).toLocaleTimeString(currentLocale(), CLOCK);
}

export function formatDateTime(epoch: number): string {
  return new Date(epoch).toLocaleString(currentLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    ...CLOCK,
    timeZoneName: "short",
  });
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const RECURRENCE_LABEL: Record<Schedule["recurrence"], string> = {
  none: msg("Tidak berulang"),
  daily: msg("Setiap hari"),
  weekly: msg("Setiap minggu"),
  monthly: msg("Setiap bulan"),
};

export interface Invitable {
  code: string;
  topic: string;
  passcode: string;
  schedule?: Schedule | null;
  nextStartsAt?: number | null;
  e2ee?: boolean;
  e2eeKey?: string;
}

export function invitationText(meeting: Invitable): string {
  const { schedule, nextStartsAt } = meeting;
  const when = schedule && formatDateTime(nextStartsAt ?? schedule.startsAt);
  return [
    t("Anda diundang ke rapat Asway Meeting."),
    "",
    t("Topik: {topic}", { topic: meeting.topic }),
    when && t("Waktu: {when}", { when }),
    schedule && schedule.recurrence !== "none" && t("Berulang: {recurrence}", { recurrence: translate(RECURRENCE_LABEL[schedule.recurrence]) }),
    "",
    t("Gabung lewat link:"),
    inviteLink(meeting.code, meeting.passcode, meeting.e2eeKey),
    "",
    `Meeting ID: ${formatCode(meeting.code)}`,
    meeting.passcode && `Passcode: ${meeting.passcode}`,
    meeting.e2eeKey && t("Kunci enkripsi: {key}", { key: formatKey(meeting.e2eeKey) }),
    meeting.e2ee &&
      !meeting.e2eeKey &&
      t("Rapat ini terenkripsi ujung ke ujung. Minta kunci enkripsinya langsung kepada host."),
  ]
    .filter((line) => typeof line === "string")
    .join("\n");
}

const stamp = (epoch: number) => new Date(epoch).toISOString().replace(/[-:]|\.\d{3}/g, "");
const FREQUENCY = { none: null, daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY" } as const;

/** Kunci enkripsi sengaja tidak disertakan, karena link ini dibuka di server Google. */
export function googleCalendarLink(invitation: Invitable & { schedule: Schedule }): string {
  const meeting = { ...invitation, e2eeKey: undefined };
  const { startsAt, durationMinutes, recurrence } = meeting.schedule;
  const url = new URL("https://calendar.google.com/calendar/render");
  url.searchParams.set("action", "TEMPLATE");
  url.searchParams.set("text", meeting.topic);
  url.searchParams.set("dates", `${stamp(startsAt)}/${stamp(startsAt + durationMinutes * 60_000)}`);
  url.searchParams.set("details", invitationText(meeting));
  url.searchParams.set("location", inviteLink(meeting.code, meeting.passcode));
  if (FREQUENCY[recurrence]) url.searchParams.set("recur", `RRULE:FREQ=${FREQUENCY[recurrence]}`);
  return url.toString();
}

export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const downloadText = (name: string, type: string, content: string) =>
  downloadBlob(name, new Blob([content], { type }));

/** Sel yang diawali tanda rumus diberi kutip agar tidak dijalankan Excel saat file dibuka. */
export function downloadCsv(name: string, rows: (string | number)[][]) {
  const cell = (value: string | number) => {
    const text = String(value);
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
  };
  downloadText(name, "text/csv;charset=utf-8", `\ufeff${rows.map((r) => r.map(cell).join(",")).join("\r\n")}`);
}

/** Tanggal dan jam yang aman dipakai sebagai nama file. */
export function fileStamp(epoch: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const d = new Date(epoch);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`;
}

export function downloadCalendarFile(meeting: Invitable & { schedule: Schedule }) {
  const { startsAt, durationMinutes, recurrence } = meeting.schedule;
  const escape = (text: string) =>
    text.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\n/g, "\\n");
  // RFC 5545: baris maksimal 75 oktet; karakter non-ASCII dihitung konservatif.
  const fold = (line: string) => line.match(/.{1,36}/gu)!.join("\r\n ");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Asway Meeting//EN",
    "BEGIN:VEVENT",
    `UID:${meeting.code}@asway-meeting`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(startsAt)}`,
    `DTEND:${stamp(startsAt + durationMinutes * 60_000)}`,
    FREQUENCY[recurrence] && `RRULE:FREQ=${FREQUENCY[recurrence]}`,
    `SUMMARY:${escape(meeting.topic)}`,
    `DESCRIPTION:${escape(invitationText(meeting))}`,
    `LOCATION:${escape(inviteLink(meeting.code, meeting.passcode, meeting.e2eeKey))}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter((line): line is string => Boolean(line));
  downloadText(`${meeting.code}.ics`, "text/calendar", lines.map(fold).join("\r\n"));
}

/** Menerima Meeting ID (dengan atau tanpa spasi) maupun link undangan. */
export function parseInvite(
  input: string,
): { code: string; passcode: string; e2eeKey: string } | null {
  const link = input.match(/\/j\/(\d{10,11})(?:\?.*?\bpwd=([^&\s]+))?/);
  const key = normalizeKey(input.match(/#key=([\w-]+)/)?.[1] ?? "");
  const e2eeKey = isKey(key) ? key : "";
  if (link) return { code: link[1], passcode: decodeURIComponent(link[2] ?? ""), e2eeKey };
  const digits = input.replace(/[\s-]/g, "");
  return /^\d{10,11}$/.test(digits) ? { code: digits, passcode: "", e2eeKey: "" } : null;
}
