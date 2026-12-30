import type { ImageSegmenter } from "@mediapipe/tasks-vision";
import { createPersonSegmenter } from "./vision";

const MASK_WIDTH = 256;
const MASK_HEIGHT = 144;
const FPS = 20;
/** Mencari tepi orang paling banyak memakai sekian bagian waktu; sisanya untuk halaman. */
const SEGMENT_SHARE = 0.35;
/** Lebar gambar hasil; kursi di ruangan bersama tidak pernah lebih besar dari ini. */
const MAX_WIDTH = 640;

interface Seat {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  mask: OffscreenCanvas;
  onReady(): void;
  segmentedAt: number;
  drawnAt: number;
}

/**
 * Memotong latar video semua orang di immersive view. Mencari tepi orang itu mahal, jadi dilakukan
 * bergiliran, satu orang setiap kali. Videonya sendiri digambar terus dengan tepi terakhir, sehingga
 * di rapat ramai gambarnya tetap mulus dan hanya tepinya yang sedikit terlambat.
 */
class CutoutStudio {
  private readonly seats = new Set<Seat>();
  private segmenter: Promise<ImageSegmenter> | null = null;
  private running = false;
  private readonly input = new OffscreenCanvas(MASK_WIDTH, MASK_HEIGHT);

  /** `onReady` dipanggil saat potongan pertama sudah tergambar. Mengembalikan fungsi untuk berhenti. */
  add(video: HTMLVideoElement, canvas: HTMLCanvasElement, onReady: () => void) {
    const mask = new OffscreenCanvas(MASK_WIDTH, MASK_HEIGHT);
    const seat: Seat = { video, canvas, mask, onReady, segmentedAt: 0, drawnAt: 0 };
    this.seats.add(seat);
    if (!this.running) void this.run();
    return () => {
      this.seats.delete(seat);
    };
  }

  private async run() {
    this.running = true;
    try {
      const segmenter = await (this.segmenter ??= createPersonSegmenter());
      let segmentAfter = 0;
      while (this.seats.size > 0) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        const playing = [...this.seats].filter(({ video }) => video.videoWidth > 0);
        const [stalest] = playing.toSorted((a, b) => a.segmentedAt - b.segmentedAt);
        if (stalest && now >= segmentAfter && now - stalest.segmentedAt >= 1000 / FPS) {
          this.segment(segmenter, stalest);
          stalest.segmentedAt = now;
          const end = performance.now();
          segmentAfter = end + (end - now) * (1 / SEGMENT_SHARE - 1);
        }
        for (const seat of playing) {
          if (seat.segmentedAt === 0 || now - seat.drawnAt < 1000 / FPS) continue;
          this.draw(seat);
          if (seat.drawnAt === 0) seat.onReady();
          seat.drawnAt = now;
        }
      }
    } catch (error) {
      // Tanpa model, peserta tetap tampil di dalam bingkai seperti biasa.
      console.warn("[asway] Latar tidak bisa dipotong:", error);
      this.segmenter = null;
      this.seats.clear();
    } finally {
      this.running = false;
    }
  }

  private segment(segmenter: ImageSegmenter, { video, mask }: Seat) {
    this.input.getContext("2d")!.drawImage(video, 0, 0, MASK_WIDTH, MASK_HEIGHT);
    const result = segmenter.segment(this.input);
    const person = result.confidenceMasks![0].getAsFloat32Array();
    const alpha = new ImageData(MASK_WIDTH, MASK_HEIGHT);
    for (let i = 0; i < person.length; i++) {
      // Tepi dipertajam: di bawah 0,35 dianggap latar, di atas 0,75 dianggap orang.
      alpha.data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, (person[i] - 0.35) / 0.4));
    }
    result.close();
    mask.getContext("2d")!.putImageData(alpha, 0, 0);
  }

  private draw({ video, canvas, mask }: Seat) {
    const width = Math.min(MAX_WIDTH, video.videoWidth);
    const height = Math.round((width * video.videoHeight) / video.videoWidth);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d")!;
    context.globalCompositeOperation = "copy";
    context.drawImage(video, 0, 0, width, height);
    context.globalCompositeOperation = "destination-in";
    context.drawImage(mask, 0, 0, width, height);
  }
}

let studio: CutoutStudio | undefined;
export const cutoutStudio = () => (studio ??= new CutoutStudio());
