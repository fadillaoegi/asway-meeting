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
  await host.getByRole("button", { name: "Senja" }).click();
  await expect
    .poll(async () => { const [r, g] = await color(); return r - g; }, { timeout: 60_000 })
    .toBeGreaterThan(15);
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
