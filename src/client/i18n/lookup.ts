import { en } from "./en";
import { serverMessages } from "./server-messages";

export type Params = Record<string, string | number>;

/** Mengisi `{nama}` dan memilih "tunggal|jamak" menurut `count`. */
export function format(text: string, params: Params, locale?: string): string {
  const [one, many] = text.split("|");
  const chosen = many !== undefined && params.count !== 1 ? many : one;
  return chosen.replace(/\{(\w+)\}/g, (slot, name: string) => (params[name] ?? slot).toLocaleString(locale));
}

const texts: Record<string, string> = { ...serverMessages, ...en };

// Pesan server sudah terisi ("Maksimal 50 polling."), jadi dicocokkan dengan polanya.
const patterns = Object.entries(serverMessages)
  .filter(([source]) => source.includes("{"))
  .map(([source, target]) => {
    const names = [...source.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
    const escaped = source.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, "([^]+)");
    return { names, target, regex: new RegExp(`^${escaped}$`) };
  });

/** Padanan Inggris; teks yang tidak dikenal dikembalikan apa adanya. */
export function lookup(text: string): string {
  if (Object.hasOwn(texts, text)) return texts[text];
  for (const { names, target, regex } of patterns) {
    const match = regex.exec(text);
    if (match) return format(target, Object.fromEntries(names.map((name, i) => [name, match[i + 1]])));
  }
  return text;
}
