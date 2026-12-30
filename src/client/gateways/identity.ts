/** Identitas tanpa login: semuanya tersimpan di browser ini. */

const TAB_KEY = "asway.tab";
const DEVICE_KEY = "asway.device";
const OWNED_KEY = "asway.meetings";
const PERSONAL_KEY = "asway.personal";

export interface OwnedMeetingKey {
  code: string;
  ownerToken: string;
}

/**
 * Bertahan saat refresh, tetapi berbeda di tab hasil "Duplicate": browser menyalin sessionStorage
 * ketika tab asal masih terbuka, sehingga nilainya hanya ditulis tepat saat halaman ditutup.
 */
function loadTabId(): string {
  const id = sessionStorage.getItem(TAB_KEY) ?? crypto.randomUUID();
  sessionStorage.removeItem(TAB_KEY);
  window.addEventListener("pagehide", () => sessionStorage.setItem(TAB_KEY, id));
  window.addEventListener("pageshow", () => sessionStorage.removeItem(TAB_KEY));
  return id;
}

let cachedTabId: string | undefined;
export function tabId(): string {
  return (cachedTabId ??= loadTabId());
}

export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function ownedMeetings(): OwnedMeetingKey[] {
  try {
    return JSON.parse(localStorage.getItem(OWNED_KEY) ?? "[]") as OwnedMeetingKey[];
  } catch {
    return [];
  }
}

export function rememberMeeting(key: OwnedMeetingKey) {
  const others = ownedMeetings().filter((m) => m.code !== key.code);
  localStorage.setItem(OWNED_KEY, JSON.stringify([key, ...others].slice(0, 200)));
}

export function forgetMeeting(code: string) {
  localStorage.setItem(
    OWNED_KEY,
    JSON.stringify(ownedMeetings().filter((m) => m.code !== code)),
  );
}

export function ownerTokenFor(code: string): string | undefined {
  return ownedMeetings().find((m) => m.code === code)?.ownerToken;
}

export function personalMeetingCode(): string | null {
  return localStorage.getItem(PERSONAL_KEY);
}

export function rememberPersonalMeeting(code: string) {
  localStorage.setItem(PERSONAL_KEY, code);
}
