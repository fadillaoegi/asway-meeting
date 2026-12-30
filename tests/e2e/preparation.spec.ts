import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { createMeeting, enter, enterAsHost, expectInside, expectPlaying, test } from "./helpers";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("polling dan breakout disiapkan sebelum rapat, lalu host share ke semua room", async ({ browser, page }) => {
  test.slow();
  const response = await page.request.post("/api/meetings", {
    data: {
      topic: "Pelatihan",
      kind: "scheduled",
      options: { waitingRoom: false },
      schedule: { startsAt: Date.now() + 3_600_000, durationMinutes: 60, timeZone: "Asia/Jakarta", recurrence: "none" },
    },
  });
  const { meeting: created, ownerToken } = await response.json();
  const meeting = { ...created, ownerToken };
  await page.goto("/");
  await page.evaluate(
    ([code, token]) => localStorage.setItem("asway.meetings", JSON.stringify([{ code, ownerToken: token }])),
    [meeting.code, ownerToken],
  );
  await page.reload();

  const menu = () => page.getByRole("button", { name: "Menu Pelatihan" });
  await menu().click();
  await button(page, "Siapkan polling").click();
  await button(page, "Buat polling").click();
  await page.getByLabel("Judul").fill("Cek pemahaman");
  await page.getByLabel("Teks pertanyaan 1").fill("Sudah jelas?");
  await page.getByLabel("Pertanyaan 1 pilihan 1").fill("Sudah");
  await page.getByLabel("Pertanyaan 1 pilihan 2").fill("Belum");
  await button(page, "Simpan").click();
  await expect(page.getByText("Cek pemahaman")).toBeVisible();
  await button(page, "Tutup").click();

  await menu().click();
  await button(page, "Siapkan breakout rooms").click();
  await button(page, "Tambah room").click();
  await page.getByLabel("Nama room 1").fill("Tim Biru");
  await page.getByLabel("Peserta room 1").fill("budi\ncici");
  await button(page, "Simpan").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await button(host, "Polls").click();
  await expect(host.getByText("Cek pemahaman")).toBeVisible();
  await button(host, "Tutup").click();

  await button(host, "Breakout Rooms").click();
  await button(host, "Buat").click();
  await expect(host.getByTestId("breakout-room")).toContainText("Budi");
  await button(host, "Buka semua room").click();
  await button(budi, "Masuk room").last().click();
  await expect(budi.getByTestId("breakout-bar")).toContainText("Tim Biru");
  // Yang datang belakangan tetap diundang ke room yang disiapkan untuknya.
  const cici = await enter(browser, meeting, "Cici");
  await expect(cici.getByText("Host mengundang Anda ke Tim Biru")).toBeVisible();
  await button(host, "Tutup").click();

  await button(host, "Share Screen").click();
  await host.getByLabel("Share ke semua breakout room").check();
  await button(host, "Layar, window, atau tab").click();
  const share = "section[aria-label='Share dari Hana Host'] video";
  await expectPlaying(budi, share);
  await expect(budi.getByTestId("breakout-bar")).toContainText("Tim Biru");
  await expect(button(budi, "Anotasi")).toHaveCount(0);

  // Pindah ke ruang utama dan kembali: share tetap terlihat di keduanya.
  await button(budi, "Kembali ke ruang utama").click();
  await expectPlaying(budi, share);
  await button(budi, "Masuk room").first().click();
  await budi.getByRole("dialog").getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(budi.getByTestId("breakout-bar")).toContainText("Tim Biru");
  await expectPlaying(budi, share);
  await budi.screenshot({ path: test.info().outputPath("share-ke-room.png") });

  await button(host, "Stop share").click();
  await expect(budi.locator(share)).toHaveCount(0);
  // Share berikutnya memakai koneksi baru dan harus sampai juga.
  await button(host, "Share Screen").click();
  await host.getByLabel("Share ke semua breakout room").check();
  await button(host, "Layar, window, atau tab").click();
  await expectPlaying(budi, share);
});

test("whiteboard host muncul lagi di rapat berikutnya", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const open = async (host: Page) => {
    await button(host, "Share Screen").click();
    await button(host, "Whiteboard").click();
    await expect(host.getByTestId("whiteboard")).toBeVisible();
  };
  const strokes = (host: Page) => host.getByTestId("annotations").locator("polyline");

  const first = await enterAsHost(browser, meeting);
  await open(first);
  const box = (await first.getByTestId("whiteboard").boundingBox())!;
  await first.mouse.move(box.x + 100, box.y + 100);
  await first.mouse.down();
  await first.mouse.move(box.x + 250, box.y + 160, { steps: 5 });
  await first.mouse.up();
  await expect(strokes(first)).toHaveCount(1);
  await button(first, "End").click();
  await button(first, "End meeting for all").click();
  await expect(button(first, "End")).toHaveCount(0);

  const second = await enterAsHost(browser, meeting);
  await open(second);
  await expect(strokes(second)).toHaveCount(1);
});
