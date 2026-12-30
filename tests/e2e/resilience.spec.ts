import { expect, type Page } from "@playwright/test";
import { createMeeting, enter, enterAsHost, expectInside, expectPlaying, tileMenu, tileVideo, test } from "./helpers";

/** Memutus WebSocket rapat seolah jaringan sempat hilang. */
async function dropSocket(page: Page) {
  await page.evaluate(() => {
    const sockets = (window as unknown as { __sockets: WebSocket[] }).__sockets;
    sockets.filter((s) => s.url.endsWith("/ws")).at(-1)!.close();
  });
}

test("koneksi sinyal yang putus tersambung lagi tanpa kehilangan peran atau video", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await (await browser.newContext()).newPage();
  await host.addInitScript(
    ([code, ownerToken]) => {
      localStorage.setItem("asway.meetings", JSON.stringify([{ code, ownerToken }]));
      const list: WebSocket[] = [];
      Object.assign(window, {
        __sockets: list,
        WebSocket: class extends WebSocket {
          constructor(url: string, protocols?: string[]) {
            super(url, protocols);
            list.push(this);
          }
        },
      });
    },
    [meeting.code, meeting.ownerToken],
  );
  await host.goto(`/j/${meeting.code}`);
  await host.getByLabel("Nama Anda").fill("Hana Host");
  await host.getByRole("button", { name: "Mulai rapat" }).click();
  await expectInside(host);
  const budi = await enter(browser, meeting, "Budi");
  await expectPlaying(budi, tileVideo("Hana Host"));

  await dropSocket(host);
  await expect(host.getByText(/Menyambung ulang/)).toBeVisible();
  await expect(host.getByText(/Menyambung ulang/)).toBeHidden();
  await expect(host.getByRole("button", { name: "End" })).toBeVisible();
  await tileMenu(host, "Budi", "Mute");
  await expect(budi.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
  await expectPlaying(budi, tileVideo("Hana Host"));
});

test("host yang menutup browser digantikan, lalu otomatis kembali jadi host", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await host.close();
  await expect(budi.getByRole("button", { name: "End" })).toBeVisible({ timeout: 20_000 });
  const again = await enter(browser, meeting, "Hana Host", { owner: true });
  await expect(again.getByRole("button", { name: "End" })).toBeVisible();
  await expect(budi.getByRole("button", { name: "Leave", exact: true })).toBeVisible();
});

test("alternative host memulai rapat dengan host key", async ({ browser, page }) => {
  const meeting = await createMeeting(page, { waitingRoom: false, joinBeforeHost: true });
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await tileMenu(budi, "Budi", "Claim host");
  await budi.getByLabel(/Host key/).fill(meeting.hostKey);
  await budi.getByRole("button", { name: "Claim", exact: true }).click();
  await expect(budi.getByRole("button", { name: "End" })).toBeVisible();
});

test("dua tab di browser yang sama menjadi dua peserta berbeda", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const second = await host.context().newPage();
  await second.goto(`/j/${meeting.code}?pwd=${meeting.passcode}`);
  await second.getByLabel("Nama Anda").fill("Tab Kedua");
  await second.getByRole("button", { name: "Gabung" }).click();
  await expect(second.getByRole("button", { name: "Leave", exact: true })).toBeVisible();
  await expect(host.getByRole("button", { name: "End" })).toBeVisible();
  await expect(host.getByRole("button", { name: "Participants (2)" })).toBeVisible();
});
