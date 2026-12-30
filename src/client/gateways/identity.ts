/** Identitas tab dan perangkat, tersimpan di browser ini. Akunnya sendiri dikenali server dari cookie. */

const TAB_KEY = "asway.tab";
const DEVICE_KEY = "asway.device";
const LEGACY_KEY = "asway.meetings";
const RETURN_KEY = "asway.return";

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

/** Bukti pembuat rapat dari sebelum ada login. */
export function legacyMeetings(): { code: string; ownerToken: string }[] {
  try {
    return JSON.parse(localStorage.getItem(LEGACY_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function forgetLegacyMeetings() {
  localStorage.removeItem(LEGACY_KEY);
}

/** Halaman yang dibuka lagi setelah masuk. Tidak lewat URL, karena link rapat bisa memuat kunci enkripsi. */
export function openSignIn(page: "/login" | "/register", returnTo = "/") {
  sessionStorage.setItem(RETURN_KEY, returnTo);
  window.location.assign(page);
}

export function returnAddress(): string {
  return sessionStorage.getItem(RETURN_KEY) ?? "/";
}
