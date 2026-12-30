import { expect, type Locator, type Page } from "@playwright/test";
import { createMeeting, enter, enterAsHost, expectInside, hostTool, test, tile, tileMenu } from "./helpers";

/** Gambar lebar: tengahnya berwarna, kiri dan kanannya hitam, supaya pemotongannya ikut teruji. */
async function picture(page: Page, color: string) {
  const url = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 300;
    const context = canvas.getContext("2d")!;
    context.fillRect(0, 0, 900, 300);
    context.fillStyle = fill;
    context.fillRect(300, 0, 300, 300);
    return canvas.toDataURL("image/png");
  }, color);
  return { name: "foto.png", mimeType: "image/png", buffer: Buffer.from(url.split(",")[1], "base64") };
}

/** Warna di pojok dan tengah foto yang benar-benar tergambar; null bila bukan foto. */
const colors = (avatar: Locator) =>
  avatar.evaluate((element) => {
    const image = element.querySelector("img");
    if (!image?.naturalWidth) return null;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [8, 128, 248].map((x) =>
      [...context.getImageData(x, 128, 1, 1).data.slice(0, 3)].map((value) => (value > 127 ? 1 : 0)).join(""),
    );
  });

const RED = ["100", "100", "100"];
const BLUE = ["001", "001", "001"];

test("foto profil tampil saat kamera mati; tanpa foto yang tampil inisial", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi Santoso");
  await expectInside(budi);
  await budi.getByRole("button", { name: "Stop Video" }).click();

  const avatar = tile(host, "Budi Santoso").getByTestId("avatar");
  await expect(avatar).toHaveText("BS");

  await tileMenu(budi, "Budi Santoso", "Ubah foto profil");
  const picker = budi.getByRole("region", { name: "Foto profil" });
  await picker.locator("input").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("bukan gambar") });
  await expect(picker.getByRole("alert")).toContainText("tidak bisa dibuka");
  await picker.locator("input").setInputFiles(await picture(budi, "#ff0000"));
  await expect.poll(() => colors(avatar)).toEqual(RED);
  await picker.locator("input").setInputFiles(await picture(budi, "#0000ff"));
  await expect.poll(() => colors(avatar)).toEqual(BLUE);
  await budi.keyboard.press("Escape");

  // Kamera menyala lagi: videonya yang tampil.
  await budi.getByRole("button", { name: "Start Video" }).click();
  await expect(avatar).toHaveCount(0);
  await budi.getByRole("button", { name: "Stop Video" }).click();
  await expect.poll(() => colors(avatar)).toEqual(BLUE);

  // Foto diingat browser, jadi tetap ada setelah halaman dimuat ulang.
  await budi.reload();
  await budi.getByRole("button", { name: "Gabung" }).click();
  await expectInside(budi);
  await budi.getByRole("button", { name: "Stop Video" }).click();
  await expect.poll(() => colors(avatar)).toEqual(BLUE);

  // Host bisa menyembunyikan foto semua orang, dan alamat fotonya ikut mati.
  const address = await avatar.locator("img").getAttribute("src");
  expect((await host.request.get(address!)).status()).toBe(200);
  await hostTool(host, "Menampilkan foto profil");
  await expect(avatar).toHaveText("BS");
  expect((await host.request.get(address!)).status()).toBe(404);
  await hostTool(host, "Menampilkan foto profil");
  await expect.poll(() => colors(avatar)).toEqual(BLUE);

  await tileMenu(budi, "Budi Santoso", "Ubah foto profil");
  await budi.getByRole("button", { name: "Hapus foto" }).click();
  await expect(avatar).toHaveText("BS");
});

test("foto dipilih sebelum masuk dan terlihat host di waiting room", async ({ browser, page }) => {
  const meeting = await createMeeting(page, { waitingRoom: true });
  const host = await enterAsHost(browser, meeting);
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/j/${meeting.code}?pwd=${meeting.passcode}`);
  await guest.getByLabel("Nama Anda").fill("Sari");
  const picker = guest.getByRole("region", { name: "Foto profil" });
  await expect(picker.getByTestId("avatar")).toHaveText("S");
  await picker.locator("input").setInputFiles(await picture(guest, "#ff0000"));
  await expect.poll(() => colors(picker.getByTestId("avatar"))).toEqual(RED);
  await guest.getByRole("button", { name: "Gabung" }).click();

  await host.getByRole("button", { name: /^Participants/ }).click();
  const waiting = host.getByRole("listitem").filter({ hasText: "Sari" });
  await expect.poll(() => colors(waiting.getByTestId("avatar"))).toEqual(RED);
});
