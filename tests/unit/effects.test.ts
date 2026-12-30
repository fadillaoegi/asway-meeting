import { describe, expect, it } from "vitest";
import { coverScale } from "../../src/client/gateways/backdrop-compositor";
import { detectScreenColor, formatColor, parseColor, type Rgb } from "../../src/client/gateways/chroma-key";
import { migratePreferences } from "../../src/client/preferences";

const [WIDTH, HEIGHT] = [64, 36];

function picture(colorAt: (x: number, y: number) => Rgb) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) data.set([...colorAt(x, y), 255], (y * WIDTH + x) * 4);
  }
  return data;
}
const detect = (colorAt: (x: number, y: number) => Rgb) => detectScreenColor(picture(colorAt), WIDTH, HEIGHT);

describe("green screen", () => {
  it("menemukan layar yang pencahayaannya tidak rata, dengan orang di tengah", () => {
    const found = detect((x, y) => {
      if (Math.hypot(x - 32, y - 20) < 12) return [220, 170, 140];
      const light = 1 - x / 130;
      return [20 * light, 180 * light, 70 * light];
    })!;
    expect(found[1]).toBeGreaterThan(0.4);
    expect(found[1]).toBeGreaterThan(found[0] * 3);
  });

  it("mengenali layar biru", () => {
    expect(detect(() => [10, 60, 200])![2]).toBeCloseTo(200 / 255, 2);
  });

  it("tidak menganggap ruangan biasa sebagai layar", () => {
    expect(detect(() => [205, 185, 150])).toBeNull(); // dinding krem
    expect(detect(() => [150, 95, 50])).toBeNull(); // kayu
    expect(detect(() => [8, 20, 8])).toBeNull(); // gelap
    expect(detect((x) => (x < 20 ? [20, 180, 70] : [200, 200, 200]))).toBeNull(); // hanya sebagian
  });

  it("mengubah warna bolak-balik", () => {
    expect(formatColor(parseColor("#00b140"))).toBe("#00b140");
  });
});

describe("latar", () => {
  it("memenuhi gambar tanpa berubah bentuk", () => {
    expect(coverScale(1280, 720, 1920, 1080)).toEqual([1, 1]);
    expect(coverScale(1280, 720, 1000, 1000)).toEqual([1, 0.5625]);
    expect(coverScale(720, 1280, 1280, 720)[0]).toBeCloseTo(0.316, 3);
  });

  it("pilihan dari versi lama tetap berlaku", () => {
    expect(migratePreferences({ name: "Ani", effect: { kind: "filter", filter: "mono" } })).toEqual({
      name: "Ani",
      filter: "mono",
    });
    expect(migratePreferences({ effect: { kind: "blur" } })).toEqual({ background: { kind: "blur" } });
    expect(migratePreferences({ uploadedBackgrounds: ["a", { id: "b", poster: "data:" }] })).toEqual({
      uploadedBackgrounds: [{ id: "a", poster: null }, { id: "b", poster: "data:" }],
    });
    expect(migratePreferences(undefined)).toEqual({});
  });
});
