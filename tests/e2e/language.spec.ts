import { type Browser, expect, type Page } from "@playwright/test";
import { createMeeting, enterAsHost, expectInside, signUp, type TestMeeting, test } from "./helpers";

/** Kata yang hanya ada di teks Indonesia; nama orang dan topik di tes ini sengaja tidak memuatnya. */
const INDONESIAN =
  /\b(anda|saya|yang|untuk|dan|atau|dengan|tidak|belum|sudah|sedang|semua|rapat|peserta|layar|suara|pesan|kirim|simpan|batal|tutup|hapus|ubah|buat|mulai|masuk|keluar|nama|pilih|izinkan|orang|lainnya|pengaturan|bahasa|rekam|rekaman|kamera|mikrofon|latar|undangan|jawaban|pertanyaan|ruang|menit|detik|jam)\b/i;

async function expectEnglish(page: Page) {
  const texts = await page.evaluate(() => {
    const visible = document.body.innerText.split("\n");
    const labels = [...document.querySelectorAll("[aria-label],[title],[placeholder]")].flatMap((element) =>
      ["aria-label", "title", "placeholder"].map((name) => element.getAttribute(name) ?? ""),
    );
    return [...visible, ...labels];
  });
  // Nama bahasa di pemilih bahasa dan topik dari pembuat rapat memang tidak diterjemahkan.
  const own = (text: string) => text.replace(/Bahasa Indonesia|Rapat uji/g, "");
  expect(texts.filter((text) => INDONESIAN.test(own(text)))).toEqual([]);
}

async function openWith(browser: Browser, locale: string, path: string) {
  const page = await (await browser.newContext({ locale })).newPage();
  await page.goto(path);
  return page;
}

async function enterInEnglish(browser: Browser, meeting: TestMeeting, name: string) {
  const page = await openWith(browser, "en-US", `/j/${meeting.code}?pwd=${meeting.passcode}`);
  await page.getByLabel("Your name").fill(name);
  await expectEnglish(page);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expectInside(page);
  return page;
}

test("bahasa mengikuti browser, bisa diganti, dan pilihannya diingat", async ({ browser }) => {
  const english = await openWith(browser, "en-GB", "/");
  await expect(english.getByRole("button", { name: "Join a meeting" })).toBeVisible();
  await expect(english.locator("html")).toHaveAttribute("lang", "en");
  await expectEnglish(english);

  await english.getByLabel("Language").selectOption("id");
  await expect(english.getByRole("button", { name: "Gabung rapat" })).toBeVisible();
  await expect(english.locator("html")).toHaveAttribute("lang", "id");
  await english.reload();
  await expect(english.getByRole("button", { name: "Gabung rapat" })).toBeVisible();
  await english.getByLabel("Bahasa").selectOption("auto");
  await expect(english.getByRole("button", { name: "Join a meeting" })).toBeVisible();

  const indonesian = await openWith(browser, "id-ID", "/");
  await expect(indonesian.getByRole("button", { name: "Gabung rapat" })).toBeVisible();
  const german = await openWith(browser, "de-DE", "/");
  await expect(german.getByRole("button", { name: "Join a meeting" })).toBeVisible();
});

test("beranda dalam bahasa Inggris: jadwal, undangan, dan semua dialog", async ({ browser }) => {
  const page = await openWith(browser, "en-US", "/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await signUp(page, "Amy");
  await page.reload();
  await button("Join a meeting").click();
  await page.getByLabel("Meeting ID or invite link").fill("12");
  await button("Continue").click();
  await expect(page.getByText("Enter a 10–11 digit Meeting ID")).toBeVisible();
  await expectEnglish(page);
  await page.keyboard.press("Escape");

  await button("Schedule a meeting").click();
  await page.getByLabel("Topic").fill("Weekly sync");
  await page.getByLabel("Recurrence").selectOption("weekly");
  await page.getByLabel("Allow joining before host").check();
  await expectEnglish(page);
  await button("Save").click();
  await expect(page.getByText("Repeats: Every week")).toBeVisible();
  await expectEnglish(page);
  await button("Close").click();

  for (const [item, title] of [
    ["Prepare polls", "Polls for Weekly sync"],
    ["Prepare breakout rooms", "Breakout rooms for Weekly sync"],
    ["Cloud recordings", "Cloud recordings of Weekly sync"],
    ["Attendance report", "Reports for Weekly sync"],
    ["Edit", "Edit meeting"],
  ]) {
    await button("Weekly sync menu").click();
    await expectEnglish(page);
    await button(item).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
    await expectEnglish(page);
    if (item === "Prepare polls") {
      await button("Create poll").click();
      await expectEnglish(page);
      await button("Cancel").click();
    }
    await button(item === "Edit" ? "Cancel" : "Close").click();
  }
});

test("satu rapat, dua bahasa: tiap orang melihat bahasanya sendiri", async ({ browser, page }) => {
  test.setTimeout(90_000);
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const amy = await enterInEnglish(browser, meeting, "Amy");
  await expect(host.getByText("Amy masuk ke rapat")).toBeVisible();
  await expect(host.getByRole("button", { name: "Lainnya" })).toBeVisible();
  // Topik dari pembuat rapat tidak ikut diterjemahkan.
  await expect(amy.getByText("Rapat uji").first()).toBeVisible();

  await host.getByRole("button", { name: /^Participants/ }).first().click();
  await host.getByRole("button", { name: "Menu Amy" }).last().click();
  await host.getByRole("button", { name: "Jadikan co-host" }).click();
  await expect(amy.getByText("You are now a co-host")).toBeVisible();

  // Sekarang co-host, Amy melihat semua menu.
  const click = (name: string | RegExp) => amy.getByRole("button", { name, exact: true }).first().click();
  for (const menu of ["Audio options", "Video options", "Screen share options", "Captions", "Reactions", "Host Tools", "More", "View"]) {
    await click(menu);
    await expectEnglish(amy);
    await amy.keyboard.press("Escape");
  }
  await click(/^Participants/);
  await expectEnglish(amy);
  await click("Chat");
  await expectEnglish(amy);
  for (const item of ["Polls", "Breakout Rooms", "Share Screen"]) {
    await click(item);
    await expect(amy.getByRole("dialog")).toBeVisible();
    await expectEnglish(amy);
    await amy.keyboard.press("Escape");
    await expect(amy.getByRole("dialog")).toHaveCount(0);
  }
  for (const item of [
    "Set up language interpretation",
    "Meeting info and invitation",
    "Report a problem",
    "Settings and shortcuts",
  ]) {
    await click("More");
    await click(item);
    await expect(amy.getByRole("dialog")).toBeVisible();
    await expectEnglish(amy);
    if (item === "Settings and shortcuts") {
      for (const tab of ["Audio", "Background & effects", "General & shortcuts"]) {
        await amy.getByRole("tab", { name: tab }).click();
        await expectEnglish(amy);
      }
      // Berganti bahasa di tengah rapat tidak memutus rapatnya.
      await amy.getByLabel("Language").selectOption("id");
      await expect(amy.getByRole("tab", { name: "Umum & pintasan" })).toBeVisible();
      await expect(amy.getByRole("button", { name: "Lainnya", includeHidden: true })).toBeAttached();
      await expect(host.getByText("Amy keluar dari rapat")).toHaveCount(0);
      await amy.getByLabel("Bahasa").selectOption("en");
    }
    await amy.keyboard.press("Escape");
    await expect(amy.getByRole("dialog")).toHaveCount(0);
  }
});

test("pesan kesalahan dari server diterjemahkan", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const visitor = await openWith(browser, "en-US", `/j/${meeting.code}`);
  await visitor.getByLabel("Your name").fill("Amy");
  await visitor.getByLabel("Passcode").fill("salah");
  await visitor.getByRole("button", { name: "Join", exact: true }).click();
  await expect(visitor.getByText("Wrong passcode. Please try again.")).toBeVisible();
  const missing = await openWith(browser, "en-US", "/j/10000000000");
  await expect(missing.getByText("Meeting ID not found.")).toBeVisible();
  await expectEnglish(missing);
});
