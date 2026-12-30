import { t } from "@/client/i18n";
import { baseLanguage, languageLabel } from "@/client/languages";

// Translator API (Chrome 138+) belum ada di definisi tipe DOM bawaan TypeScript.
interface TranslatorInstance {
  translate(text: string): Promise<string>;
}
interface TranslatorApi {
  availability(pair: Pair): Promise<"unavailable" | "downloadable" | "downloading" | "available">;
  create(pair: Pair): Promise<TranslatorInstance>;
}
interface Pair {
  sourceLanguage: string;
  targetLanguage: string;
}

const api = () => (globalThis as { Translator?: TranslatorApi }).Translator;

export const supportsTranslation = () => api() !== undefined;

/** Menerjemahkan di perangkat sendiri; teks rapat tidak dikirim ke layanan luar. */
export class CaptionTranslator {
  private readonly pairs = new Map<string, Promise<TranslatorInstance | null>>();

  constructor(private readonly onStatus: (message: string, tone: "info" | "error") => void) {}

  /** Panggil langsung dari klik: browser hanya mengunduh paket bahasa setelah tindakan pengguna. */
  prepare(sources: string[], target: string) {
    for (const source of new Set(sources)) {
      if (baseLanguage(source) !== baseLanguage(target)) void this.pair(source, target);
    }
  }

  async translate(text: string, source: string, target: string): Promise<string | null> {
    const translator = await this.pair(source, target);
    return translator ? translator.translate(text).catch(() => null) : null;
  }

  private pair(source: string, target: string) {
    const key = `${baseLanguage(source)}>${baseLanguage(target)}`;
    const existing = this.pairs.get(key);
    if (existing) return existing;
    const created = this.create(source, target);
    this.pairs.set(key, created);
    return created;
  }

  private async create(source: string, target: string): Promise<TranslatorInstance | null> {
    const pair = { sourceLanguage: baseLanguage(source), targetLanguage: baseLanguage(target) };
    const name = t("{source} ke {target}", { source: languageLabel(source), target: languageLabel(target) });
    const translator = api();
    const availability = await translator?.availability(pair).catch(() => "unavailable" as const);
    if (!translator || !availability || availability === "unavailable") {
      this.onStatus(t("Terjemahan {name} tidak tersedia di browser ini.", { name }), "error");
      return null;
    }
    if (availability !== "available") this.onStatus(t("Mengunduh paket bahasa {name}…", { name }), "info");
    try {
      return await translator.create(pair);
    } catch {
      // Boleh dicoba lagi, misalnya karena unduhan butuh klik atau jaringan sempat putus.
      this.pairs.delete(`${pair.sourceLanguage}>${pair.targetLanguage}`);
      this.onStatus(t("Paket bahasa {name} gagal disiapkan. Pilih lagi bahasanya di menu Captions.", { name }), "error");
      return null;
    }
  }
}
