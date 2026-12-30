/** Merah, hijau, dan biru, masing-masing 0 sampai 1. */
export type Rgb = [number, number, number];

export function parseColor(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export const formatColor = (color: Rgb) =>
  `#${color.map((part) => Math.round(part * 255).toString(16).padStart(2, "0")).join("")}`;

const BIN_DEGREES = 15;
/** Bagian tepi yang harus sewarna supaya dianggap green screen. */
const MIN_SHARE = 0.55;

/** Hanya hijau dan biru; warna dinding kayu atau krem terlalu dekat dengan warna kulit. */
const isScreenHue = (hue: number) => (hue >= 75 && hue < 170) || (hue >= 190 && hue < 260);

/**
 * Warna green screen, dibaca dari tepi atas, kiri, dan kanan gambar, tempat orangnya jarang berada.
 * null bila tepinya tidak didominasi satu warna hijau atau biru.
 */
export function detectScreenColor(rgba: Uint8ClampedArray, width: number, height: number): Rgb | null {
  const bins = new Map<number, { count: number; sum: Rgb }>();
  let total = 0;
  for (let y = 0; y < height * 0.7; y++) {
    for (let x = 0; x < width; x++) {
      if (y >= height * 0.1 && x >= width * 0.1 && x < width * 0.9) continue;
      total++;
      const at = (y * width + x) * 4;
      const [r, g, b] = [rgba[at], rgba[at + 1], rgba[at + 2]];
      const max = Math.max(r, g, b);
      const range = max - Math.min(r, g, b);
      if (max < 40 || range / max < 0.3) continue;
      const sector = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
      const hue = (sector * 60 + 360) % 360;
      if (!isScreenHue(hue)) continue;
      const key = Math.floor(hue / BIN_DEGREES);
      const bin = bins.get(key) ?? { count: 0, sum: [0, 0, 0] };
      bin.count++;
      bin.sum = [bin.sum[0] + r, bin.sum[1] + g, bin.sum[2] + b];
      bins.set(key, bin);
    }
  }
  const [best] = [...bins].sort(([, a], [, b]) => b.count - a.count);
  if (!best) return null;
  // Warna di batas dua kelompok terbagi ke tetangganya.
  const group = [best[0] - 1, best[0], best[0] + 1].flatMap((key) => bins.get(key) ?? []);
  const count = group.reduce((sum, bin) => sum + bin.count, 0);
  if (count / total < MIN_SHARE) return null;
  return [0, 1, 2].map((part) => group.reduce((sum, bin) => sum + bin.sum[part], 0) / count / 255) as Rgb;
}
