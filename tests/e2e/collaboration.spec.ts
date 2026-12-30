import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import {
  createMeeting,
  enter,
  enterAsHost,
  expectInside,
  expectPlaying,
  test,
  tile,
  tileMenu,
  tileVideo,
} from "./helpers";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function sendChat(page: Page, text: string) {
  if (!(await page.getByRole("textbox", { name: "Tulis pesan" }).isVisible())) {
    await page.getByRole("button", { name: /^Chat/ }).first().click();
  }
  await page.getByRole("textbox", { name: "Tulis pesan" }).fill(text);
  await page.keyboard.press("Enter");
}

test("breakout rooms: undangan, isolasi, bantuan, siaran, lalu kembali bersama", async ({ browser, page }) => {
  test.slow();
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  const cici = await enter(browser, meeting, "Cici");
  await expectInside(cici);

  await button(host, "Breakout Rooms").click();
  const dialog = host.getByRole("dialog");
  await dialog.getByLabel("Jumlah room").fill("2");
  await dialog.getByLabel(/Atur sendiri/).check();
  await button(host, "Buat").click();
  const label = dialog.getByText("Budi", { exact: true });
  expect((await label.boundingBox())!.width).toBeGreaterThan(20);
  await button(cici, "Mute").click();
  await dialog.getByLabel("Room untuk Budi").selectOption({ label: "Room 1" });
  await dialog.getByLabel("Room untuk Cici").selectOption({ label: "Room 1" });
  await dialog.getByText("Opsi", { exact: true }).click();
  await dialog.getByLabel("Hitung mundur sebelum ditutup").selectOption("10");
  await button(host, "Buka semua room").click();

  for (const guest of [budi, cici]) {
    await expect(guest.getByText("Host mengundang Anda ke Room 1")).toBeVisible();
    await button(guest, "Masuk room").last().click();
    await expect(guest.getByTestId("breakout-bar")).toContainText("Room 1");
  }
  // Video mengalir di dalam room, dan host di ruang utama tidak lagi terlihat.
  await expectPlaying(budi, tileVideo("Cici"));
  await expectPlaying(cici, tileVideo("Budi"));
  await expect(tile(budi, "Hana Host")).toHaveCount(0);
  await button(host, "Tutup").click();
  await expect(tile(host, "Budi")).toHaveCount(0);

  await sendChat(budi, "rahasia room satu");
  await expect(cici.getByText(/rahasia room satu/).first()).toBeVisible();
  await expect(host.getByText(/rahasia room satu/)).toHaveCount(0);

  await button(budi, "Minta bantuan").click();
  await expect(host.getByText("Budi minta bantuan")).toBeVisible();
  await button(host, "Masuk room").click();
  await expectPlaying(host, tileVideo("Budi"));

  await button(host, "Breakout Rooms").click();
  await host.getByLabel("Pesan ke semua room").fill("Sebentar lagi selesai");
  await button(host, "Kirim").click();
  await expect(cici.getByText(/Sebentar lagi selesai/)).toBeVisible();
  await button(host, "Tutup semua room").click();
  await button(host, "Tutup").click();
  await expect(cici.getByText(/Semua kembali ke ruang utama dalam/)).toBeVisible();
  await expect(cici.getByTestId("breakout-bar")).toBeHidden({ timeout: 20_000 });
  await expectPlaying(cici, tileVideo("Hana Host"));
  await expectPlaying(host, tileVideo("Cici"));
  // Yang mute tetap mute walau sudah dua kali pindah ruangan.
  await expect(button(cici, "Unmute")).toBeVisible();
  await expect(button(budi, "Mute")).toBeVisible();
});

test("dipindah ke room saat media masih menyambung tidak memutus koneksi", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  await button(host, "Breakout Rooms").click();
  await host.getByLabel("Jumlah room").fill("1");
  await button(host, "Buat").click();
  await host.getByText("Opsi", { exact: true }).click();
  await host.getByLabel("Pindahkan peserta otomatis").click();
  await expect(host.getByLabel("Pindahkan peserta otomatis")).toBeChecked();
  await button(host, "Buka semua room").click();

  const budi = await enter(browser, meeting, "Budi");
  await host.getByLabel("Room untuk Budi").selectOption({ label: "Room 1" });
  await expect(budi.getByTestId("breakout-bar")).toContainText("Room 1");
  await expectPlaying(budi, tileVideo("Budi"));
  await expect(budi.getByText(/terputus|gagal/i)).toHaveCount(0);
  await expect(button(budi, "Mute")).toBeVisible();
});

test("polling: menjawab, membagikan hasil, lalu laporan kehadiran", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);

  await button(host, "Polls").click();
  await button(host, "Buat polling").click();
  await host.getByLabel("Judul").fill("Kuis singkat");
  await host.getByLabel("Kuis dengan jawaban benar").check();
  await host.getByLabel("Teks pertanyaan 1").fill("Ibu kota Jawa Barat?");
  await host.getByLabel("Pertanyaan 1 pilihan 1").fill("Bandung");
  await host.getByLabel("Pertanyaan 1 pilihan 2").fill("Semarang");
  await host.getByLabel("Pilihan 1 benar").check();
  await button(host, "Simpan").click();
  await expect(budi.getByText("Kuis singkat")).toHaveCount(0);
  await button(host, "Mulai").click();

  await expect(budi.getByRole("dialog", { name: "Kuis singkat" })).toBeVisible();
  await expect(button(budi, "Kirim jawaban")).toBeDisabled();
  await button(budi, "Tutup").click();
  await button(budi, "Polls").click();
  await budi.getByLabel("Bandung").check();
  await button(budi, "Kirim jawaban").click();
  await expect(host.getByTestId("poll")).toContainText("1 (100%)");
  await button(host, "Akhiri").click();
  await expect(budi.getByText(/^Hasil:/)).toHaveCount(0);
  await button(host, "Bagikan hasil").click();
  await expect(budi.getByRole("dialog", { name: "Hasil: Kuis singkat" })).toContainText("1 (100%)");
  await expect(budi.getByLabel("Jawaban benar")).toBeVisible();
  await button(host, "Tutup").click();

  await button(host, "End").click();
  await button(host, "End meeting for all").click();
  await button(host, "Ke beranda").click();
  await button(host, "Menu Rapat uji").click();
  await button(host, "Laporan kehadiran").click();
  await expect(host.getByTestId("report")).toContainText("Budi");
  const download = host.waitForEvent("download");
  await button(host, "Unduh polling").click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv).toContain('"Kuis singkat","Budi","Ibu kota Jawa Barat?","Bandung"');
});

test("rekaman: izin, pemberitahuan, dan file yang bisa diputar", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await expectPlaying(budi, tileVideo("Hana Host"));

  await button(budi, "Record").click();
  await expect(host.getByText("Budi ingin merekam rapat")).toBeVisible();
  await button(host, "Izinkan").click();
  await tile(host, "Budi").hover();
  await button(host, "Menu Budi").first().click();
  await expect(button(host, "Cabut izin merekam")).toBeVisible();
  await host.keyboard.press("Escape");

  await button(budi, "Record").click();
  await expect(host.getByText("Rapat ini sedang direkam")).toBeVisible();
  await button(host, "Mengerti").click();
  await expect(host.getByTestId("recording")).toHaveText("Merekam");
  await budi.waitForTimeout(5000);

  const download = budi.waitForEvent("download");
  await button(budi, "Record").click();
  await button(budi, "Hentikan dan simpan").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Rapat uji .+\.(mp4|webm)$/);
  await expect(host.getByTestId("recording")).toHaveCount(0);

  const bytes = await readFile(await file.path());
  const type = file.suggestedFilename().endsWith("mp4") ? "video/mp4" : "video/webm";
  const played = await page.evaluate(
    async ([base64, mime]) => {
      const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const video = document.createElement("video");
      video.muted = true;
      video.src = URL.createObjectURL(new Blob([data], { type: mime }));
      await video.play();
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
      const context = canvas.getContext("2d")!;
      context.drawImage(video, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height);
      let green = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 1] > 100 && pixels[i] < 100 && pixels[i + 2] < 60) green++;
      }
      const audio = await new AudioContext().decodeAudioData(data.buffer);
      const peak = audio.getChannelData(0).reduce((max, v) => Math.max(max, Math.abs(v)), 0);
      return { width: video.videoWidth, time: video.currentTime, green: green / (pixels.length / 4), seconds: audio.duration, peak };
    },
    [bytes.toString("base64"), type],
  );
  expect(played.width).toBe(1280);
  expect(played.time).toBeGreaterThan(1.5);
  // Kamera tiruan Chrome berwarna hijau dan berbunyi "bip".
  expect(played.green).toBeGreaterThan(0.2);
  expect(played.seconds).toBeGreaterThan(3);
  expect(played.peak).toBeGreaterThan(0.01);
});

test("whiteboard digambar bersama dan bisa disimpan", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);

  await button(host, "Share Screen").click();
  await button(host, "Whiteboard").click();
  await expect(budi.getByTestId("whiteboard")).toBeVisible();
  const draw = async (who: Page, from: number) => {
    const box = (await who.getByTestId("whiteboard").boundingBox())!;
    await who.mouse.move(box.x + box.width * from, box.y + box.height * 0.3);
    await who.mouse.down();
    await who.mouse.move(box.x + box.width * (from + 0.2), box.y + box.height * 0.6, { steps: 5 });
    await who.mouse.up();
  };
  await draw(host, 0.1);
  await draw(budi, 0.5);
  await expect(host.getByTestId("annotations").locator("polyline")).toHaveCount(2);
  await expect(budi.getByTestId("annotations").locator("polyline")).toHaveCount(2);

  await button(host, "Hanya saya yang menggambar").click();
  await expect(button(budi, "Gambar")).toHaveCount(0);
  await expect(budi.getByTestId("annotations").locator("polyline")).toHaveCount(2);

  const download = budi.waitForEvent("download");
  await button(budi, "Simpan gambar").click();
  const png = await readFile(await (await download).path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  await button(host, "Tutup whiteboard").click();
  await expect(budi.getByTestId("whiteboard")).toHaveCount(0);
});

test("live caption tampil untuk peserta lain dan masuk transkrip", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  // Pengenal suara asli butuh layanan Google, jadi di sini diganti tiruan.
  await browser.contexts().at(-1)!.addInitScript(() => {
    class FakeRecognition {
      onresult: ((event: unknown) => void) | null = null;
      timer: ReturnType<typeof setInterval> | undefined;
      start() {
        this.timer = setInterval(() => {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "selamat pagi semua" } }] });
        }, 1000);
      }
      abort() {
        clearInterval(this.timer);
      }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition });
  });
  await host.reload();
  await host.getByRole("button", { name: /^(Gabung|Mulai rapat)$/ }).click();
  await expectInside(host);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  // Pengenal suara Chrome yang asli menganggap bunyi bip mikrofon tiruan sebagai kata-kata.
  await button(budi, "Mute").click();

  await button(host, "Captions").click();
  await button(host, "Aktifkan live caption untuk semua").click();
  await host.keyboard.press("Escape");
  await expect(budi.getByTestId("captions")).toContainText("selamat pagi semua");
  await button(host, "Mute").click();
  await expect(budi.getByTestId("captions")).toBeHidden();
  await button(budi, "Captions").click();
  await button(budi, "Lihat transkrip").click();
  await expect(budi.getByRole("dialog", { name: "Transkrip" })).toContainText("selamat pagi semua");
});

test("mencabut izin menghentikan rekaman peserta", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await tileMenu(host, "Budi", "Izinkan merekam");
  await button(budi, "Record").click();
  await expect(budi.getByTestId("recording")).toBeVisible();
  await button(host, "Mengerti").click();
  const download = budi.waitForEvent("download");
  await tileMenu(host, "Budi", "Cabut izin merekam");
  // Yang sudah terekam tetap disimpan.
  await download;
  await expect(budi.getByTestId("recording")).toHaveCount(0);
});
