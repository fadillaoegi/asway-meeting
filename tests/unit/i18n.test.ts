import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { detectLanguage } from "../../src/client/i18n/detect";
import { en } from "../../src/client/i18n/en";
import { format, lookup } from "../../src/client/i18n/lookup";
import { serverMessages } from "../../src/client/i18n/server-messages";

const slots = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort();
const shape = (text: string) => text.replace(/\{\w+\}/g, "{}");

/** Semua teks di `new DomainError(kode, teks)`, dengan bagian `${…}` menjadi `{}`. */
function domainErrors(): string[] {
  const found: string[] = [];
  const text = (node: ts.Node): string[] => {
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isTemplateExpression(node)) {
      return [node.head.text + node.templateSpans.map((span) => `{}${span.literal.text}`).join("")];
    }
    return ts.isConditionalExpression(node) ? [...text(node.whenTrue), ...text(node.whenFalse)] : [];
  };
  for (const folder of ["domain", "application", "infrastructure", "server", "app"]) {
    for (const file of readdirSync(join("src", folder), { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      const path = join("src", folder, file);
      const visit = (node: ts.Node) => {
        if (ts.isNewExpression(node) && node.expression.getText() === "DomainError") {
          found.push(...text(node.arguments![1]));
        }
        ts.forEachChild(node, visit);
      };
      visit(ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true));
    }
  }
  return found;
}

describe("bahasa", () => {
  it("mengikuti urutan bahasa di browser", () => {
    expect(detectLanguage(["id-ID", "en-US"])).toBe("id");
    expect(detectLanguage(["en-GB", "id"])).toBe("en");
    expect(detectLanguage(["fr-FR", "id-ID", "en"])).toBe("id");
    expect(detectLanguage(["jv-ID"])).toBe("id");
    expect(detectLanguage(["de-DE", "ja"])).toBe("en");
    expect(detectLanguage([])).toBe("en");
  });

  it("isian terjemahan sama dengan isian aslinya", () => {
    for (const [source, target] of Object.entries({ ...en, ...serverMessages })) {
      for (const variant of target.split("|")) expect(slots(variant), source).toEqual(slots(source));
    }
  });

  it("setiap pesan aturan dari server punya padanan Inggris", () => {
    const known = new Set(Object.keys(serverMessages).map(shape));
    const errors = domainErrors();
    expect(errors.length).toBeGreaterThan(80);
    expect(errors.filter((message) => !known.has(message))).toEqual([]);
  });

  it("memilih bentuk tunggal dan jamak", () => {
    expect(format(en["{count} jawaban"], { count: 1 })).toBe("1 answer");
    expect(format(en["{count} jawaban"], { count: 0 })).toBe("0 answers");
    expect(format(en["{count} jam"], { count: 1.5 }, "en-US")).toBe("1.5 hours");
    expect(format("{count} jam", { count: 1.5 }, "id-ID")).toBe("1,5 jam");
  });

  it("menerjemahkan pesan server yang sudah terisi, dan membiarkan teks asing", () => {
    expect(lookup("Rapat sudah penuh (maksimal 100).")).toBe("The meeting is full (up to 100).");
    expect(lookup("Jawab dulu “Setuju? (ya/tidak)”.")).toBe("Answer “Setuju? (ya/tidak)” first.");
    expect(lookup("Sinkron mingguan")).toBe("Sinkron mingguan");
    expect(lookup("constructor")).toBe("constructor");
  });
});
