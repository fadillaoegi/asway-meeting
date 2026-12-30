export type Language = "id" | "en";

/** Jawa dan Sunda ikut Indonesia; "in" adalah kode lama untuk bahasa Indonesia. */
const CLOSEST: Record<string, Language> = { id: "id", in: "id", jv: "id", su: "id", en: "en" };

/** Bahasa pertama di pengaturan browser yang tersedia; selain itu Inggris. */
export function detectLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const match = CLOSEST[tag.toLowerCase().split("-")[0]];
    if (match) return match;
  }
  return "en";
}

/** Chrome dan Safari mengikuti bahasa komputer kecuali pengguna mengubahnya di pengaturan browser. */
export const browserLanguages = (): readonly string[] =>
  typeof navigator === "undefined" ? [] : navigator.languages;
