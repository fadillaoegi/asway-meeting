import { ExternalE2EEKeyProvider, isE2EESupported, type RoomOptions } from "livekit-client";
import { t } from "@/client/i18n";

/**
 * Kunci enkripsi ujung ke ujung. Dibuat di browser dan dibagikan lewat bagian `#` pada link, yang
 * tidak pernah dikirim browser ke server. Jangan masukkan ke permintaan HTTP atau WebSocket apa pun.
 */
const KEYS = "asway.keys";
// 32 karakter tanpa yang mudah tertukar (I, O, 0, 1); 20 karakter = 100 bit.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LENGTH = 20;

const stored = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEYS) ?? "{}");
  } catch {
    return {};
  }
};

export const keyFor = (code: string): string => stored()[code] ?? "";

export function ensureKey(code: string): string {
  const existing = keyFor(code);
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(LENGTH));
  const key = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
  localStorage.setItem(KEYS, JSON.stringify({ ...stored(), [code]: key }));
  return key;
}

export function forgetKey(code: string) {
  const { [code]: _removed, ...others } = stored();
  void _removed;
  localStorage.setItem(KEYS, JSON.stringify(others));
}

export const normalizeKey = (input: string) => input.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const isKey = (key: string) => normalizeKey(key).length === LENGTH;
export const formatKey = (key: string) => key.replace(/(.{5})(?=.)/g, "$1-");

/** Dibacakan antar peserta: bila angkanya sama, kunci mereka sama. */
export async function securityCode(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`asway:${key}`));
  const view = new DataView(digest);
  return [0, 4, 8, 12].map((at) => String(view.getUint32(at) % 100_000).padStart(5, "0")).join(" ");
}

export async function createEncryption(key: string) {
  if (!isE2EESupported()) {
    throw new Error(t("Browser ini belum mendukung rapat terenkripsi ujung ke ujung."));
  }
  const keyProvider = new ExternalE2EEKeyProvider();
  await keyProvider.setKey(key);
  const worker = new Worker(new URL("./e2ee.worker.ts", import.meta.url), { type: "module" });
  return { keyProvider, worker } satisfies RoomOptions["encryption"];
}
