export const LANGUAGES: [code: string, label: string][] = [
  ["id-ID", "Indonesia"],
  ["en-US", "Inggris"],
  ["ms-MY", "Melayu"],
  ["jv-ID", "Jawa"],
  ["su-ID", "Sunda"],
  ["ar-SA", "Arab"],
  ["zh-CN", "Mandarin"],
  ["ja-JP", "Jepang"],
  ["ko-KR", "Korea"],
];

export const languageLabel = (code: string) => LANGUAGES.find(([value]) => value === code)?.[1] ?? code;

/** "id-ID" menjadi "id": penerjemah browser tidak membedakan wilayah. */
export const baseLanguage = (code: string) => code.split("-")[0];
