import { spawn } from "node:child_process";
import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, expect, type Page } from "@playwright/test";
import {
  createMeeting,
  enter,
  enterAsHost,
  expectInside,
  expectPlaying,
  test,
  type TestMeeting,
  tileVideo,
} from "./helpers";

// Butuh Docker: jalankan `pnpm run dev:cloud`, lalu `pnpm run test:e2e:cloud`.
test.skip(process.env.CLOUD_RECORDING !== "1", "Mesin perekam tidak dijalankan");
test.describe.configure({ timeout: 120_000 });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function record(host: Page, item: string) {
  await button(host, "Record").click();
  await button(host, item).click();
}

/** Beranda pemilik rapat di profil browser yang sama, dengan daftar rekamannya terbuka. */
async function openRecordings(host: Page) {
  await host.goto("/");
  await button(host, "Menu Rapat uji").click();
  await button(host, "Rekaman cloud").click();
}

const ready = (page: Page) => page.getByTestId("recording-part").getByText("Unduh");

/** Memutar bagian ke-`index` dari awal sampai lewat 1 detik, lalu memeriksa gambar dan suaranya. */
const play = (page: Page, index = 0) =>
  page
    .getByTestId("recording-part")
    .nth(index)
    .locator("video")
    .evaluate(async (element) => {
      const video = element as HTMLVideoElement & { webkitAudioDecodedByteCount: number };
      video.muted = true;
      await video.play();
      while (video.currentTime < 1) await new Promise((resolve) => setTimeout(resolve, 50));
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [64, 36];
      const context = canvas.getContext("2d")!;
      context.drawImage(video, 0, 0, 64, 36);
      const { data } = context.getImageData(0, 0, 64, 36);
      video.pause();
      // Bisa digeser hanya bila server melayani rentang byte.
      video.currentTime = video.duration - 0.5;
      await new Promise((resolve) => video.addEventListener("seeked", resolve, { once: true }));
      return {
        width: video.videoWidth,
        height: video.videoHeight,
        duration: video.duration,
        hasAudio: video.webkitAudioDecodedByteCount > 0,
        colors: new Set(Array.from({ length: 64 * 36 }, (_, i) => data.slice(i * 4, i * 4 + 3).join())).size,
      };
    });

async function meet(browser: Browser, page: Page): Promise<{ meeting: TestMeeting; host: Page; budi: Page }> {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await expectPlaying(budi, tileVideo("Hana Host"));
  return { meeting, host, budi };
}

test("rekaman cloud: jeda, lanjut, berakhir bersama rapat, lalu dibagikan", async ({ browser, page }) => {
  const { host, budi } = await meet(browser, page);

  await record(host, "Rekam ke cloud");
  await expect(budi.getByText("Rapat ini sedang direkam")).toBeVisible();
  await button(budi, "Mengerti").click();
  // Yang memulai tidak perlu diberi tahu.
  await expect(host.getByText("Rapat ini sedang direkam")).toHaveCount(0);
  await expect(budi.getByTestId("recording")).toHaveText("Merekam", { timeout: 40_000 });
  // Perekam tidak terlihat sebagai peserta.
  await expect(button(budi, "Participants (2)")).toBeVisible();
  await host.waitForTimeout(4000);

  await record(host, "Jeda rekaman cloud");
  await expect(budi.getByTestId("recording")).toHaveText("Rekaman dijeda");
  await record(host, "Lanjutkan rekaman cloud");
  await expect(budi.getByTestId("recording")).toHaveText("Merekam", { timeout: 40_000 });
  await host.waitForTimeout(4000);

  // Rekaman dirapikan sendiri walau host tidak menghentikannya dulu.
  await button(host, "End").click();
  await button(host, "End meeting for all").click();
  await expect(budi.getByText(/berakhir|diakhiri/).first()).toBeVisible();
  await openRecordings(host);
  await expect(ready(host)).toHaveCount(2, { timeout: 40_000 });
  for (const index of [0, 1]) {
    const result = await play(host, index);
    expect(result).toMatchObject({ width: 1280, height: 720, hasAudio: true });
    expect(result.duration).toBeGreaterThan(3);
    expect(result.duration).toBeLessThan(20);
    // Layar kosong hanya punya satu warna.
    expect(result.colors).toBeGreaterThan(5);
  }

  await button(host, "Bagikan").click();
  const link = (await host.getByTestId("share-link").textContent())!;
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "Rapat uji" })).toBeVisible();
  await expect(ready(visitor)).toHaveCount(2);
  const file = (await visitor.locator("video").first().getAttribute("src"))!;
  expect((await visitor.request.get(file, { headers: { Range: "bytes=0-99" } })).status()).toBe(206);

  await button(host, "Berhenti membagikan").click();
  await expect(host.getByTestId("share-link")).toHaveCount(0);
  await visitor.reload();
  await expect(visitor.getByText("tidak lagi dibagikan")).toBeVisible();
  expect((await visitor.request.get(file)).status()).toBe(404);

  const owned = (await host.locator("video").first().getAttribute("src"))!;
  host.on("dialog", (dialog) => void dialog.accept());
  await button(host, "Hapus").click();
  await expect(host.getByText("Belum ada rekaman.")).toBeVisible();
  expect((await host.request.get(owned)).status()).toBe(404);
});

test("rekaman cloud tetap berjalan saat ruang utama kosong", async ({ browser, page }) => {
  const { host, budi } = await meet(browser, page);
  await button(budi, "Record").click();
  await expect(host.getByText("Budi ingin merekam rapat")).toBeVisible();
  await expect(budi.getByText("Rekam ke cloud")).toHaveCount(0);
  await button(host, "Tolak").click();

  await record(host, "Rekam ke cloud");
  await expect(host.getByTestId("recording")).toHaveText("Merekam", { timeout: 40_000 });
  await button(budi, "Mengerti").click();

  await button(host, "Breakout Rooms").click();
  await button(host, "Buat").click();
  await button(host, "Buka semua room").click();
  await button(budi, "Masuk room").last().click();
  await expect(budi.getByTestId("breakout-bar")).toContainText("Room 1");
  // Yang di breakout room tidak ikut terekam, jadi penandanya hilang.
  await expect(budi.getByTestId("recording")).toHaveCount(0);
  await host.keyboard.press("Escape");
  await button(host, "End").click();
  await button(host, "Leave meeting").click();
  // LiveKit bawaannya menutup ruang yang kosong setelah 20 detik.
  await budi.waitForTimeout(25_000);
  await expect(budi.getByTestId("recording")).toHaveText("Merekam");
});

test("live streaming sampai ke server RTMP, lalu kegagalannya diberitahukan", async ({ browser, page }) => {
  const output = path.join(await mkdtemp(path.join(tmpdir(), "asway-rtmp-")), "siaran.mp4");
  const receiver = spawn("ffmpeg", [
    ...["-loglevel", "error", "-listen", "1", "-i", "rtmp://0.0.0.0:1936/live/kunci-uji"],
    ...["-t", "6", "-c", "copy", "-y", output],
  ]);
  const finished = new Promise<number | null>((resolve) => receiver.on("exit", resolve));
  try {
    const { host, budi } = await meet(browser, page);
    await button(host, "Lainnya").click();
    await button(host, "Siarkan langsung").click();
    await host.getByLabel("URL streaming").fill("rtmp://host.docker.internal:1936/live");
    await host.getByLabel("Stream key").fill("kunci-uji");
    await host.getByLabel("Halaman untuk menonton (opsional)").fill("https://contoh.test/tonton");
    await button(host, "Mulai siaran").click();

    await expect(budi.getByText("Rapat ini sedang disiarkan langsung")).toBeVisible();
    await button(budi, "Mengerti").click();
    await expect(budi.getByTestId("stream")).toContainText("LIVE", { timeout: 40_000 });
    await expect(budi.getByRole("link", { name: "Tonton" })).toHaveAttribute("href", "https://contoh.test/tonton");

    expect(await finished).toBe(0);
    expect((await stat(output)).size).toBeGreaterThan(100_000);
    // Penerimanya sudah tutup, jadi siarannya putus tanpa diminta host.
    await expect(host.getByText("Live streaming berhenti.")).toBeVisible();
    await expect(budi.getByTestId("stream")).toHaveCount(0);
  } finally {
    receiver.kill();
  }
});
