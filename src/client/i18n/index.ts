import { useEffect, useSyncExternalStore } from "react";
import { usePreferences } from "@/client/preferences";
import { browserLanguages, detectLanguage, type Language } from "./detect";
import { en } from "./en";
import { format, lookup, type Params } from "./lookup";

export type { Language } from "./detect";
/** Teks Indonesia yang sudah punya padanan Inggris; teks lain ditolak TypeScript. */
export type Message = keyof typeof en;

export function currentLanguage(): Language {
  const { language } = usePreferences.getState();
  return language === "auto" ? detectLanguage(browserLanguages()) : language;
}

/** Untuk tanggal dan jam: "en-GB" tetap memakai kebiasaan Inggris, bukan Amerika. */
export function currentLocale(): string {
  if (currentLanguage() === "id") return "id-ID";
  return browserLanguages().find((tag) => tag.toLowerCase().startsWith("en")) ?? "en-US";
}

/** Panggil saat menggambar atau saat kejadian berlangsung, jangan di konstanta modul (lihat `msg`). */
export function t(message: Message, params: Params = {}): string {
  return format(currentLanguage() === "en" ? en[message] : message.split("||")[0], params, currentLocale());
}

/** Menandai teks di konstanta modul supaya terdaftar di kamus; tampilkan lewat `translate`. */
export const msg = (message: Message): string => message;

/** Untuk teks yang baru diketahui saat berjalan: pesan dari server dan isi konstanta. */
export function translate(text: string): string {
  return currentLanguage() === "en" ? lookup(text) : text.split("||")[0];
}

function subscribe(onChange: () => void): () => void {
  const unsubscribe = usePreferences.subscribe(onChange);
  window.addEventListener("languagechange", onChange);
  return () => {
    unsubscribe();
    window.removeEventListener("languagechange", onChange);
  };
}

/**
 * Dipasang di komponen paling atas tiap halaman: bila bahasa berganti, seluruh isinya digambar ulang
 * sehingga `t()` di bawahnya ikut berganti. Bernilai null saat render di server.
 */
export function useLanguage(): Language | null {
  const language = useSyncExternalStore<Language | null>(subscribe, currentLanguage, () => null);
  useEffect(() => {
    if (language) document.documentElement.lang = language;
  }, [language]);
  return language;
}
