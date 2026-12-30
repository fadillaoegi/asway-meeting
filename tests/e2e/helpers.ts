import { type Browser, expect, type Page, test as base } from "@playwright/test";
import type { CreateMeetingPayload } from "../../src/contracts";

/** Menutup browser semua peserta seusai tes, agar kamera dan encoder-nya tidak terus berjalan. */
export const test = base.extend<{ closeParticipants: void }>({
  closeParticipants: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().flatMap((context) => context.pages().map(removeUploads)));
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});

/** Latar unggahan tes ikut terkirim ke Google Drive bila server yang diuji memakainya, jadi dibuang lagi. */
async function removeUploads(page: Page) {
  await page
    .evaluate(async () => {
      const { state } = JSON.parse(localStorage.getItem("asway.preferences") ?? "{}");
      const uploads: { id: string }[] = state?.uploadedBackgrounds ?? [];
      await Promise.all(uploads.map(({ id }) => fetch(`/api/backgrounds/${id}`, { method: "DELETE" })));
    })
    .catch(() => undefined); // halaman yang sudah ditutup atau belum dibuka
}

export interface TestMeeting {
  code: string;
  passcode: string;
  hostKey: string;
  ownerToken: string;
}

export async function createMeeting(
  page: Page,
  options: CreateMeetingPayload["options"] = { waitingRoom: false },
): Promise<TestMeeting> {
  const response = await page.request.post("/api/meetings", {
    data: { topic: "Rapat uji", kind: "instant", options },
  });
  const { meeting, ownerToken } = await response.json();
  return { ...meeting, ownerToken };
}

/** Setiap orang memakai profil browser sendiri, seperti pengguna sungguhan. */
export async function enter(
  browser: Browser,
  meeting: TestMeeting,
  name: string,
  { owner = false, withLink = true } = {},
): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  if (owner) {
    await page.addInitScript(
      ([code, ownerToken]) =>
        localStorage.setItem("asway.meetings", JSON.stringify([{ code, ownerToken }])),
      [meeting.code, meeting.ownerToken],
    );
  }
  // Banyak encoder HD tiruan dalam satu mesin membuat tes lambat dan tidak stabil.
  await page.addInitScript(() => {
    const key = "asway.preferences";
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ state: { hd: false }, version: 0 }));
    }
  });
  await page.goto(`/j/${meeting.code}${withLink ? `?pwd=${meeting.passcode}` : ""}`);
  await page.getByLabel("Nama Anda").fill(name);
  await page.getByRole("button", { name: /^(Gabung|Mulai rapat)$/ }).click();
  return page;
}

export const enterAsHost = async (browser: Browser, meeting: TestMeeting) => {
  const page = await enter(browser, meeting, "Hana Host", { owner: true });
  await expectInside(page);
  return page;
};

export const expectInside = (page: Page) =>
  expect(page.getByRole("button", { name: /^(End|Leave)$/ })).toBeVisible();

export const tile = (page: Page, name: string) =>
  page.locator(`[data-testid=tile][data-participant="${name}"]`).first();

/** Benar-benar menerima gambar, bukan sekadar elemen <video> yang tampil. */
export async function expectPlaying(page: Page, selector: string) {
  await expect
    .poll(() =>
      page.locator(selector).first().evaluate((element) => {
        const video = element as HTMLVideoElement;
        return video.videoWidth > 0 && video.currentTime > 0;
      }),
    )
    .toBe(true);
}

export const tileVideo = (name: string) =>
  `[data-testid=tile][data-participant="${name}"] video:not(.hidden)`;

export async function tileMenu(page: Page, name: string, item: string) {
  await tile(page, name).hover();
  await page.getByRole("button", { name: `Menu ${name}` }).first().click();
  await page.getByRole("button", { name: item, exact: true }).last().click();
}

export async function hostTool(page: Page, item: string) {
  await page.getByRole("button", { name: "Host Tools" }).click();
  await page.getByRole("button", { name: item, exact: true }).last().click();
  await page.keyboard.press("Escape");
}
