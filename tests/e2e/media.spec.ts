import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { createMeeting, enter, enterAsHost, expectInside, expectPlaying, tile, tileVideo, test } from "./helpers";

const fixture = (name: string) => path.join(__dirname, "fixtures", name);

/** Warna rata-rata [r, g, b] dari gambar yang benar-benar diterima. */
const averageColor = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((element) => {
    const canvas = new OffscreenCanvas(16, 16);
    const context = canvas.getContext("2d")!;
    context.drawImage(element as HTMLVideoElement, 0, 0, 16, 16);
    const { data } = context.getImageData(0, 0, 16, 16);
    return [0, 1, 2].map((c) => {
      let sum = 0;
      for (let i = c; i < data.length; i += 4) sum += data[i];
      return sum / 256;
    });
  });

test("filter dan virtual background terlihat oleh peserta lain", async ({ browser, page }) => {
  test.slow(); // model segmentasi berat tanpa GPU
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectPlaying(budi, tileVideo("Hana Host"));
  const color = () => averageColor(budi, tileVideo("Hana Host"));
  const [r, g] = await color();
  expect(g - r).toBeGreaterThan(40); // kamera tiruan Chrome berwarna hijau

  await host.getByRole("button", { name: "Lainnya" }).click();
  await host.getByRole("button", { name: "Latar dan efek" }).click();
  await host.getByRole("button", { name: "Hitam putih" }).click();
  await expect.poll(async () => { const [r, g] = await color(); return Math.abs(g - r); }).toBeLessThan(12);
  // Latar dan filter dipakai bersamaan: Senja aslinya kemerahan, dan filternya membuatnya tetap abu-abu.
  await host.getByRole("button", { name: "Senja" }).click();
  await host.waitForTimeout(3000);
  const [r2, g2] = await color();
  expect(Math.abs(g2 - r2)).toBeLessThan(12);
  await host.getByRole("group", { name: "Filter video" }).getByRole("button", { name: "Tidak ada" }).click();
  await expect
    .poll(async () => { const [r, g] = await color(); return r - g; }, { timeout: 60_000 })
    .toBeGreaterThan(15);
});

/** Gambar satu warna sebagai file unggahan. */
async function plainPicture(page: Page, color: string) {
  const url = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1350;
    const context = canvas.getContext("2d")!;
    context.fillStyle = fill;
    context.fillRect(0, 0, 2400, 1350);
    return canvas.toDataURL("image/png");
  }, color);
  return { name: "latar.png", mimeType: "image/png", buffer: Buffer.from(url.split(",")[1], "base64") };
}

test("latar unggahan berganti tanpa memperlihatkan kamera asli, diingat, dan bisa dihapus", async ({ browser, page }) => {
  test.slow();
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectPlaying(budi, tileVideo("Hana Host"));
  const color = () => averageColor(budi, tileVideo("Hana Host"));
  const looks = (check: (rgb: number[]) => boolean) =>
    expect.poll(async () => check(await color()), { timeout: 60_000 }).toBe(true);
  const isRed = ([r, g, b]: number[]) => r > 150 && g < 80 && b < 80;
  const isBlue = ([r, g, b]: number[]) => b > 150 && r < 80 && g < 80;

  await host.getByRole("button", { name: "Lainnya" }).click();
  await host.getByRole("button", { name: "Latar dan efek" }).click();
  const backgrounds = host.getByRole("group", { name: "Latar belakang" });
  const input = backgrounds.locator("input[type=file]");
  await input.setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("bukan gambar") });
  await expect(host.getByRole("dialog").getByRole("alert")).toContainText("tidak bisa dibuka");
  await input.setInputFiles(await plainPicture(host, "#e01010"));
  await looks(isRed);

  // Catat setiap gambar yang diterima Budi selama latarnya diganti-ganti.
  await budi.evaluate((selector) => {
    const context = new OffscreenCanvas(16, 16).getContext("2d", { willReadFrequently: true })!;
    const seen = { frames: 0, camera: 0 };
    Object.assign(window, { seen });
    let last = "";
    const watch = () => {
      requestAnimationFrame(watch);
      // Elemennya dicari ulang, karena dibuat baru saat kamera dimatikan lalu dinyalakan.
      const video = document.querySelector<HTMLVideoElement>(selector);
      if (!video?.videoWidth || `${video.currentTime}` === last) return;
      last = `${video.currentTime}`;
      context.drawImage(video, 0, 0, 16, 16);
      const { data } = context.getImageData(0, 0, 16, 16);
      let green = 0;
      for (let i = 0; i < data.length; i += 4) green += data[i + 1] - Math.max(data[i], data[i + 2]);
      seen.frames++;
      if (green / 256 > 40) seen.camera++;
    };
    watch();
  }, tileVideo("Hana Host"));
  await input.setInputFiles(await plainPicture(host, "#1010e0"));
  await looks(isBlue);
  for (const [name, check] of [["Unggahan 1", isRed], ["Unggahan 2", isBlue]] as const) {
    await backgrounds.getByRole("button", { name, exact: true }).click();
    await looks(check);
  }
  const avatars = host.getByRole("group", { name: "Avatar" });
  await avatars.getByRole("button", { name: "Kucing" }).click();
  await looks(([r, , b]) => r > 40 && b > 100); // kucing abu-abu di depan latar biru
  await avatars.getByRole("button", { name: "Tidak ada" }).click();
  await looks(isBlue);

  // Latar diganti selagi kamera mati, lalu kamera dinyalakan: langsung memakai yang baru.
  await host.keyboard.press("Escape");
  await host.getByRole("button", { name: "Stop Video" }).click();
  await expect(tile(budi, "Hana Host").getByTestId("avatar")).toBeVisible();
  await host.getByRole("button", { name: "Lainnya" }).click();
  await host.getByRole("button", { name: "Latar dan efek" }).click();
  await backgrounds.getByRole("button", { name: "Unggahan 1", exact: true }).click();
  await host.keyboard.press("Escape");
  await host.getByRole("button", { name: "Start Video" }).click();
  await expectPlaying(budi, tileVideo("Hana Host"));
  await looks(isRed);
  const seen = () => budi.evaluate(() => (window as unknown as { seen: { frames: number; camera: number } }).seen);
  expect((await seen()).frames).toBeGreaterThan(30);
  expect((await seen()).camera).toBe(0);
  // Pengamatnya sendiri terbukti bekerja: tanpa latar, kamera aslinya memang tertangkap.
  await host.getByRole("button", { name: "Lainnya" }).click();
  await host.getByRole("button", { name: "Latar dan efek" }).click();
  await backgrounds.getByRole("button", { name: "Tidak ada" }).click();
  await expect.poll(async () => (await seen()).camera).toBeGreaterThan(0);
  await backgrounds.getByRole("button", { name: "Unggahan 1", exact: true }).click();
  await looks(isRed);

  // Diingat browser: setelah dimuat ulang, latarnya sudah terpasang sejak halaman bersiap.
  await host.reload();
  await expect
    .poll(async () => isRed(await averageColor(host, "main video")), { timeout: 60_000 })
    .toBe(true);
  await host.getByRole("button", { name: /^(Gabung|Mulai rapat)$/ }).click();
  await expectPlaying(budi, tileVideo("Hana Host"));
  await looks(isRed);

  // Menghapus yang sedang dipakai menggantinya dengan blur, dan filenya hilang dari server.
  await host.getByRole("button", { name: "Lainnya" }).click();
  await host.getByRole("button", { name: "Latar dan efek" }).click();
  const address = (await backgrounds.getByRole("button", { name: "Unggahan 1", exact: true }).locator("img").getAttribute("src"))!;
  expect((await page.request.get(address)).headers()["content-type"]).toBe("image/jpeg");
  await backgrounds.getByRole("button", { name: "Hapus unggahan 1" }).click();
  await expect(backgrounds.getByRole("button", { name: "Blur" })).toHaveAttribute("aria-pressed", "true");
  await expect(backgrounds.getByRole("button", { name: /^Unggahan/ })).toHaveCount(1);
  await looks((rgb) => !isRed(rgb));
  expect((await page.request.get(address)).status()).toBe(404);
});

test("share sebagian layar mengirim ukuran yang sudah dipotong", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await host.getByRole("button", { name: "Share Screen", exact: true }).click();
  await host.getByRole("button", { name: "Sebagian layar" }).click();
  // Tinggi jendela berubah begitu gambar layar dimuat, jadi ukur setelah itu.
  await expectPlaying(host, "dialog video");
  const box = (await host.getByRole("dialog").locator("video").boundingBox())!;
  await host.mouse.move(box.x + 10, box.y + 10);
  await host.mouse.down();
  await host.mouse.move(box.x + 10 + box.height / 2, box.y + 10 + box.height / 2, { steps: 4 });
  await host.mouse.up();
  await host.getByRole("button", { name: "Share bagian ini" }).click();
  await expectPlaying(budi, "[data-testid=share-video]");
  const ratio = await budi.getByTestId("share-video").evaluate((v: HTMLVideoElement) => v.videoWidth / v.videoHeight);
  expect(ratio).toBeCloseTo(1, 1);
});

test("berbagi file video, lalu berhenti", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await host.getByRole("button", { name: "Share Screen", exact: true }).click();
  await host.locator('input[accept="video/*"]').setInputFiles(fixture("clip.webm"));
  await expectPlaying(budi, "[data-testid=share-video]");
  await host.getByRole("button", { name: "Stop share" }).click();
  await expect(budi.getByTestId("share-video")).toBeHidden();
});

test("avatar menggantikan gambar kamera, dan immersive view memotong latar", async ({ browser, page }) => {
  test.slow();
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectPlaying(budi, tileVideo("Hana Host"));
  const external: string[] = [];
  host.on("request", (r) => {
    if (!r.url().includes("localhost") && /^https?:/.test(r.url())) external.push(r.url());
  });

  await host.getByRole("button", { name: "View", exact: true }).click();
  await host.getByRole("button", { name: "Kafe", exact: true }).click();
  await host.keyboard.press("Escape");
  // Kamera tiruan tidak berisi orang, jadi setelah dipotong tidak ada yang tersisa.
  const cutout = tile(host, "Budi").getByTestId("cutout");
  await expect(cutout).toBeVisible();
  const opacity = await cutout.evaluate((element) => {
    const { width, height } = element as HTMLCanvasElement;
    const { data } = (element as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, width, height);
    let sum = 0;
    for (let i = 3; i < data.length; i += 4) sum += data[i];
    return sum / (data.length / 4) / 255;
  });
  expect(opacity).toBeLessThan(0.1);

  await host.getByRole("button", { name: "Lainnya" }).click();
  await host.getByRole("button", { name: "Latar dan efek" }).click();
  await host.getByRole("button", { name: "Kucing" }).click();
  // Latar avatar kucing jingga muda; kamera aslinya hijau.
  await expect
    .poll(async () => { const [r, g] = await averageColor(budi, tileVideo("Hana Host")); return r - g; })
    .toBeGreaterThan(10);
  // Avatar bukan orang, jadi penonton menampilkannya utuh dan tidak memotongnya.
  await expect(tile(budi, "Hana Host").getByTestId("cutout")).toBeHidden();
  await expect(tile(budi, "Budi").getByTestId("cutout")).toBeVisible();
  expect(external).toEqual([]);
});

/** Video yang berganti merah dan biru setiap setengah detik. */
async function blinkingVideo(page: Page) {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(20), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    let tick = 0;
    const draw = () => {
      context.fillStyle = Math.floor(tick++ / 10) % 2 ? "#1010e0" : "#e01010";
      context.fillRect(0, 0, 640, 360);
    };
    draw();
    recorder.start();
    const timer = setInterval(draw, 50);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    clearInterval(timer);
    await new Promise((resolve) => {
      recorder.onstop = resolve;
      recorder.stop();
    });
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    return btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), ""));
  });
  return { name: "latar.webm", mimeType: "video/webm", buffer: Buffer.from(base64, "base64") };
}

test("latar video terus bergerak, dan green screen mempertahankan benda di depannya", async ({ browser, page }) => {
  test.slow();
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectPlaying(budi, tileVideo("Hana Host"));
  const color = () => averageColor(budi, tileVideo("Hana Host"));
  const looks = (check: (rgb: number[]) => boolean) =>
    expect.poll(async () => check(await color()), { timeout: 60_000, intervals: [100] }).toBe(true);
  const isRed = ([r, g, b]: number[]) => r > 130 && g < 80 && b < 80;
  const isBlue = ([r, g, b]: number[]) => b > 130 && r < 80 && g < 80;

  const openEffects = async () => {
    await host.getByRole("button", { name: "Lainnya" }).click();
    await host.getByRole("button", { name: "Latar dan efek" }).click();
  };
  await openEffects();
  const backgrounds = host.getByRole("group", { name: "Latar belakang" });
  const input = backgrounds.locator("input[type=file]");
  await input.setInputFiles({ name: "x.mp4", mimeType: "video/mp4", buffer: Buffer.from("bukan video") });
  await expect(host.getByRole("dialog").getByRole("alert")).toContainText("Video ini tidak bisa dibuka");
  await input.setInputFiles(await blinkingVideo(host));
  // Dua putaran: videonya berulang, bukan hanya sampai habis.
  for (const check of [isRed, isBlue, isRed, isBlue, isRed, isBlue]) await looks(check);
  const chosen = backgrounds.getByRole("button", { name: "Unggahan 1", exact: true });
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await expect(chosen.locator("img")).toHaveAttribute("src", /^data:image\/jpeg/);

  // Tetap berjalan setelah kamera dimatikan lalu dinyalakan.
  await host.keyboard.press("Escape");
  await host.getByRole("button", { name: "Stop Video" }).click();
  await expect(tile(budi, "Hana Host").getByTestId("avatar")).toBeVisible();
  await host.getByRole("button", { name: "Start Video" }).click();
  await expectPlaying(budi, tileVideo("Hana Host"));
  for (const check of [isRed, isBlue]) await looks(check);

  // Kamera tiruan Chrome berlatar hijau dengan gambar dan angka di depannya.
  await openEffects();
  await input.setInputFiles(await plainPicture(host, "#e01010"));
  await looks(isRed);
  const kept = () =>
    budi.locator(tileVideo("Hana Host")).first().evaluate((element) => {
      const context = new OffscreenCanvas(128, 72).getContext("2d")!;
      context.drawImage(element as HTMLVideoElement, 0, 0, 128, 72);
      const { data } = context.getImageData(0, 0, 128, 72);
      let other = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 120 || data[i + 1] > 110) other++;
      return other / (128 * 72);
    });
  await expect.poll(kept).toBeLessThan(0.002);
  await host.getByLabel("Saya punya green screen").check();
  await expect.poll(kept).toBeGreaterThan(0.01);
  await looks(isRed);

  // Warna juga bisa diambil dengan mengklik videonya sendiri.
  await host.getByRole("button", { name: "Ambil dari video" }).click();
  const preview = host.getByTestId("camera-preview");
  await expect(preview).toHaveClass(/cursor-crosshair/);
  const box = (await preview.boundingBox())!;
  await preview.click({ position: { x: box.width - 8, y: box.height / 2 } });
  const [r, g, b] = (await host.locator("input[type=color]").inputValue()).match(/\w\w/g)!.map((part) => parseInt(part, 16));
  expect(g).toBeGreaterThan(Math.max(r, b) + 60);
  await looks(isRed);
  await expect.poll(kept).toBeGreaterThan(0.01);
});
