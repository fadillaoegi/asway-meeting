import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  createMeeting,
  enter,
  enterAsHost,
  expectInside,
  expectPlaying,
  test,
  tileVideo,
} from "./helpers";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const KEY = "ABCDEFGHJKLMNPQRSTUV";
const OTHER_KEY = "VUTSRQPNMLKJHGFEDCBA";

const voices = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("audio")].filter((a) => a.srcObject).map((a) => Number(a.volume.toFixed(2))).sort(),
  );

test("E2EE: kunci sama bisa saling melihat, kunci berbeda tidak, dan kunci tidak sampai ke server", async ({
  browser,
  page,
}) => {
  test.slow();
  const meeting = await createMeeting(page, { waitingRoom: false, e2ee: true });
  const join = async (name: string, key: string, owner = false) => {
    const guest = await (await browser.newContext()).newPage();
    const sent: string[] = [];
    guest.on("request", (r) => sent.push(r.url() + (r.postData() ?? "")));
    guest.on("websocket", (ws) => ws.on("framesent", ({ payload }) => sent.push(String(payload))));
    if (owner) {
      await guest.addInitScript(
        ([code, ownerToken]) => localStorage.setItem("asway.meetings", JSON.stringify([{ code, ownerToken }])),
        [meeting.code, meeting.ownerToken],
      );
    }
    await guest.goto(`/j/${meeting.code}?pwd=${meeting.passcode}${key && `#key=${key}`}`);
    await guest.getByLabel("Nama Anda").fill(name);
    return { guest, sent };
  };
  const { guest: host, sent } = await join("Hana Host", KEY, true);
  await button(host, "Mulai rapat").click();
  await expectInside(host);

  const { guest: budi } = await join("Budi", "");
  await budi.getByLabel("Kunci enkripsi").fill("salah");
  await button(budi, "Gabung").click();
  await expect(budi.getByText(/20 huruf dan angka/)).toBeVisible();
  await budi.getByLabel("Kunci enkripsi").fill("abcde-fghjk-lmnpq-rstuv");
  await button(budi, "Gabung").click();
  await expectPlaying(budi, tileVideo("Hana Host"));
  await expectPlaying(host, tileVideo("Budi"));
  await expect(host.getByText("E2EE")).toBeVisible();
  for (const guest of [host, budi]) await expect(guest.getByText(/Cocokkan kunci/)).toHaveCount(0);

  const { guest: eko } = await join("Eko", OTHER_KEY);
  await button(eko, "Gabung").click();
  await expectInside(eko);
  await expect(eko.getByText(/Cocokkan kunci enkripsinya/)).toBeVisible();
  expect(
    await eko.locator(tileVideo("Hana Host")).evaluateAll((all) => all.some((v) => (v as HTMLVideoElement).videoWidth > 0)),
  ).toBe(false);

  expect(sent.length).toBeGreaterThan(5);
  expect(sent.filter((text) => text.includes(KEY))).toEqual([]);
});

test("interpretasi: penerjemah hanya terdengar di bahasanya", async ({ browser, page }) => {
  test.slow();
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  const cici = await enter(browser, meeting, "Cici");
  await expectInside(cici);
  await expect.poll(() => voices(cici)).toEqual([1, 1]);

  await button(host, "Lainnya").click();
  await button(host, "Atur interpretasi bahasa").click();
  await button(host, "Tambah penerjemah").click();
  await host.getByLabel("Penerjemah 1", { exact: true }).selectOption({ label: "Budi" });
  await button(host, "Mulai interpretasi").click();

  // Default Budi berbicara di saluran Inggris, jadi pendengar suara asli tidak mendengarnya.
  await expect.poll(() => voices(cici)).toEqual([0, 1]);
  await button(cici, "Interpretation").click();
  await button(cici, "Inggris").click();
  await expect.poll(() => voices(cici)).toEqual([0.2, 1]);
  await button(cici, "Matikan suara asli").click();
  await expect.poll(() => voices(cici)).toEqual([0, 1]);

  await button(budi, "Interpretation").click();
  await button(budi, "Indonesia").first().click();
  await expect.poll(() => voices(cici)).toEqual([0, 1]);
  await button(cici, "Indonesia").click();
  await expect.poll(() => voices(cici)).toEqual([0, 1]);
});

test("caption diterjemahkan di perangkat penonton", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const rejoin = async (guest: Page) => {
    await guest.reload();
    await guest.getByRole("button", { name: /^(Gabung|Mulai rapat)$/ }).click();
    await expectInside(guest);
  };
  const host = await enterAsHost(browser, meeting);
  await host.context().addInitScript(() => {
    class FakeRecognition {
      onresult: ((event: unknown) => void) | null = null;
      timer: ReturnType<typeof setInterval> | undefined;
      start() {
        this.timer = setInterval(() => {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "selamat pagi" } }] });
        }, 1000);
      }
      abort() {
        clearInterval(this.timer);
      }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition });
  });
  await rejoin(host);
  const budi = await enter(browser, meeting, "Budi");
  // Model bahasa Chrome yang asli perlu diunduh, jadi yang diuji di sini alurnya saja.
  await budi.context().addInitScript(() => {
    Object.assign(window, {
      Translator: {
        availability: async () => "available",
        create: async (pair: { sourceLanguage: string; targetLanguage: string }) => ({
          translate: async (text: string) => `${pair.sourceLanguage}>${pair.targetLanguage} ${text}`,
        }),
      },
    });
  });
  await rejoin(budi);
  // Pengenal suara Chrome yang asli menganggap bunyi bip mikrofon tiruan sebagai kata-kata.
  await button(budi, "Mute").click();

  await button(host, "Captions").click();
  await button(host, "Aktifkan live caption untuk semua").click();
  await host.keyboard.press("Escape");
  await expect(budi.getByTestId("captions")).toContainText("selamat pagi");
  await button(budi, "Captions").click();
  await budi.getByText(/^Terjemahkan caption ke/).click();
  await button(budi, "Inggris").first().click();
  await budi.keyboard.press("Escape");
  await expect(budi.getByTestId("captions")).toContainText("id>en selamat pagi");
  await expect(host.getByTestId("captions")).not.toContainText("id>en");
});
