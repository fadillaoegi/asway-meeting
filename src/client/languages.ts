import { msg, translate } from "@/client/i18n";

export const LANGUAGES: [code: string, label: string][] = [
  ["id-ID", msg("Indonesia")],
  ["en-US", msg("Inggris")],
  ["ms-MY", msg("Melayu")],
  ["jv-ID", msg("Jawa")],
  ["su-ID", msg("Sunda")],
  ["ar-SA", msg("Arab")],
  ["zh-CN", msg("Mandarin")],
  ["ja-JP", msg("Jepang")],
  ["ko-KR", msg("Korea")],
];

export const languageLabel = (code: string) => translate(LANGUAGES.find(([value]) => value === code)?.[1] ?? code);

/** "id-ID" menjadi "id": penerjemah browser tidak membedakan wilayah. */
export const baseLanguage = (code: string) => code.split("-")[0];
