const SIZE = 256;

/** Memotong bagian tengah gambar menjadi persegi kecil, lalu mengembalikannya sebagai JPEG base64. */
export async function squarePhoto(file: Blob): Promise<string> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  // JPEG tidak mengenal transparan; tanpa ini latarnya menjadi hitam.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, SIZE, SIZE);
  const side = Math.min(image.width, image.height);
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  image.close();
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}

/** Untuk foto sendiri, yang belum tentu sudah dikirim ke server. */
export const ownPhoto = (jpeg: string) => (jpeg ? `data:image/jpeg;base64,${jpeg}` : null);

export const participantPhoto = (code: string, id: string | null) =>
  id ? `/api/meetings/${code}/photos/${id}` : null;

const COLORS = ["#0b7d6e", "#8a5a14", "#7a3f8f", "#2f5fa8", "#a13d52", "#4d7324"];

export function nameColor(name: string): string {
  return COLORS[[...name].reduce((sum, char) => sum + char.codePointAt(0)!, 0) % COLORS.length];
}

/** Huruf pertama dari dua kata pertama: "Budi Santoso" menjadi "BS". */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase() ?? "")
    .join("");
}
