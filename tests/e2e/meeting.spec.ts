import { expect } from "@playwright/test";
import {
  createMeeting,
  enter,
  enterAsHost,
  expectInside,
  expectPlaying,
  hostTool,
  signUp,
  tile,
  tileMenu,
  tileVideo,
  test,
} from "./helpers";

test("beranda: rapat baru langsung menuju prejoin sebagai host", async ({ page }) => {
  await signUp(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Mulai rapat baru" }).click();
  await expect(page).toHaveURL(/\/j\/\d{11}\?pwd=/);
  await page.getByLabel("Nama Anda").fill("Hana");
  await page.getByRole("button", { name: "Mulai rapat" }).click();
  await expect(page.getByRole("button", { name: "End" })).toBeVisible();
});

test("beranda: menjadwalkan, melihat undangan, lalu menghapus", async ({ page }) => {
  await signUp(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Jadwalkan rapat" }).click();
  await page.getByLabel("Topik").fill("Sinkron mingguan");
  await page.getByLabel("Pengulangan").selectOption("weekly");
  await page.getByRole("button", { name: "Simpan" }).click();
  await expect(page.getByText("Berulang: Setiap minggu")).toBeVisible();
  const calendar = page.waitForEvent("download");
  await page.getByRole("button", { name: "File .ics" }).click();
  expect((await calendar).suggestedFilename()).toMatch(/\.ics$/);
  await page.getByRole("button", { name: "Tutup" }).click();
  await expect(page.getByText("Sinkron mingguan")).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Menu Sinkron mingguan" }).click();
  await page.getByRole("button", { name: "Hapus" }).click();
  await expect(page.getByText("Sinkron mingguan")).toBeHidden();
});

test("audio dan video mengalir dua arah; host bisa mute dan meminta unmute", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await expectPlaying(host, tileVideo("Budi"));
  await expectPlaying(budi, tileVideo("Hana Host"));

  await tileMenu(host, "Budi", "Mute");
  await expect(budi.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
  await expect(tile(host, "Budi").getByLabel("Mute")).toBeVisible();

  await tileMenu(host, "Budi", "Minta unmute");
  await expect(budi.getByText("Host meminta Anda unmute")).toBeVisible();
  await budi.getByRole("dialog").getByRole("button", { name: "Unmute" }).click();
  await expect(tile(host, "Budi").getByLabel("Mute")).toBeHidden();

  await tileMenu(host, "Budi", "Matikan video");
  await expect(budi.getByRole("button", { name: "Start Video" })).toBeVisible();
  await budi.getByRole("button", { name: "Start Video" }).click();
  await expect(budi.getByText(/host mematikannya/)).toBeVisible();
});

test("mute all tanpa izin unmute, lalu tahan Spasi setelah diizinkan", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expect(tile(host, "Budi").getByLabel("Mute")).toBeHidden();

  await host.getByRole("button", { name: /^Participants/ }).click();
  await host.getByRole("button", { name: "Mute all" }).click();
  await host.getByLabel("Izinkan peserta unmute sendiri").uncheck();
  await host.getByRole("dialog").getByRole("button", { name: "Mute all" }).click();
  await budi.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect(budi.getByText("Host tidak mengizinkan Anda unmute.")).toBeVisible();

  await hostTool(host, "Unmute sendiri");
  await expect(async () => {
    await budi.keyboard.down("Space");
    await expect(budi.getByRole("button", { name: "Mute", exact: true })).toBeVisible({ timeout: 2000 });
  }).toPass();
  await budi.keyboard.up("Space");
  await expect(budi.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
});

test("passcode, waiting room, pesan ke waiting room, dan penolakan", async ({ browser, page }) => {
  const meeting = await createMeeting(page, { waitingRoom: true });
  const budi = await enter(browser, meeting, "Budi", { withLink: false });
  await budi.getByLabel("Passcode").fill("salah");
  await budi.getByRole("button", { name: "Gabung" }).click();
  await expect(budi.getByText(/Passcode salah/)).toBeVisible();
  await budi.getByLabel("Passcode").fill(meeting.passcode);
  await budi.getByRole("button", { name: "Gabung" }).click();
  await expect(budi.getByText("Menunggu host memulai rapat")).toBeVisible();

  const host = await enterAsHost(browser, meeting);
  await expect(budi.getByText("Host akan segera mengizinkan")).toBeVisible();
  await host.getByRole("button", { name: /^Participants/ }).click();
  await host.getByRole("button", { name: "Pesan" }).click();
  await host.getByLabel("Pesan", { exact: true }).fill("Sebentar ya");
  await host.getByRole("button", { name: "Kirim" }).click();
  await expect(budi.getByText("Sebentar ya")).toBeVisible();
  await host.getByRole("button", { name: "Admit", exact: true }).click();
  await expectInside(budi);

  await tileMenu(host, "Budi", "Pindahkan ke waiting room");
  await expect(budi.getByText("Host akan segera mengizinkan")).toBeVisible();
  await host.getByRole("button", { name: "Tolak" }).click();
  await expect(budi.getByText("Host tidak mengizinkan Anda masuk")).toBeVisible();
});

test("mengeluarkan peserta mencegahnya masuk lagi; kunci rapat menolak yang baru", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await tileMenu(host, "Budi", "Keluarkan");
  await host.getByRole("dialog").getByRole("button", { name: "Keluarkan" }).click();
  await expect(budi.getByText("Host mengeluarkan Anda dari rapat")).toBeVisible();
  await budi.reload();
  await budi.getByRole("button", { name: "Gabung" }).click();
  await expect(budi.getByText(/telah mengeluarkan Anda/)).toBeVisible();

  await hostTool(host, "Kunci rapat");
  const cici = await enter(browser, meeting, "Cici");
  await expect(cici.getByText(/dikunci/)).toBeVisible();
});

test("chat: umum, langsung, balas, reaksi, ubah, hapus, file, dan pembatasan", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const [budi, cici] = await Promise.all([
    enter(browser, meeting, "Budi"),
    enter(browser, meeting, "Cici"),
  ]);
  await Promise.all([expectInside(budi), expectInside(cici)]);
  for (const p of [host, budi, cici]) await p.getByRole("button", { name: /^Chat/ }).click();
  const write = async (p: typeof host, text: string) => {
    await p.getByLabel("Tulis pesan").fill(text);
    await p.getByLabel("Tulis pesan").press("Enter");
  };
  const messages = (p: typeof host) => p.getByTestId("chat-message");

  await write(budi, "Halo semua");
  await expect(messages(host)).toContainText(["Halo semua"]);
  await budi.getByLabel("Penerima chat").selectOption({ label: "Cici" });
  await write(budi, "Rahasia");
  await expect(messages(cici).filter({ hasText: "Rahasia" })).toBeVisible();
  await expect(messages(host)).toHaveCount(1);

  await messages(host).first().hover();
  await messages(host).first().getByRole("button", { name: "Balas" }).click();
  await write(host, "Halo Budi");
  await expect(messages(budi).filter({ hasText: "Halo Budi" })).toContainText("Halo semua");

  await messages(cici).first().hover();
  await messages(cici).first().getByRole("button", { name: "Beri reaksi" }).click();
  await cici.getByRole("button", { name: "👍" }).last().click();
  await expect(messages(host).first()).toContainText("👍 1");

  await messages(budi).first().hover();
  await messages(budi).first().getByRole("button", { name: "Opsi pesan" }).click();
  await budi.getByRole("button", { name: "Ubah" }).click();
  await write(budi, "Halo tim");
  await expect(messages(cici).first()).toContainText("Halo tim");
  await expect(messages(cici).first()).toContainText("(diubah)");

  await host.getByLabel("Kirim file").setInputFiles({
    name: "catatan.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("isi catatan"),
  });
  const link = messages(budi).getByRole("link", { name: /catatan\.txt/ });
  await expect(link).toBeVisible();
  const file = await budi.request.get((await link.getAttribute("href"))!);
  expect(await file.text()).toBe("isi catatan");
  expect(file.headers()["content-disposition"]).toContain("attachment");

  await messages(host).first().hover();
  await messages(host).first().getByRole("button", { name: "Opsi pesan" }).click();
  await host.getByRole("button", { name: "Hapus" }).click();
  await expect(messages(budi).first()).toContainText("Pesan dihapus");

  await hostTool(host, "Chat");
  await expect(budi.getByText("Host menonaktifkan chat.")).toBeVisible();
});

test("share screen, anotasi, jeda, dan pengambilalihan", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  const share = async (p: typeof host) => {
    await p.getByRole("button", { name: "Share Screen", exact: true }).click();
    await p.getByRole("button", { name: "Layar, window, atau tab" }).click();
  };
  await share(budi);
  await expect(host.getByText("Budi sedang share")).toBeVisible();
  await expectPlaying(host, "[data-testid=share-video]");

  await host.getByRole("button", { name: "Anotasi" }).click();
  const canvas = (await host.getByTestId("annotations").boundingBox())!;
  await host.mouse.move(canvas.x + 50, canvas.y + 50);
  await host.mouse.down();
  await host.mouse.move(canvas.x + 200, canvas.y + 120, { steps: 5 });
  await host.mouse.up();
  await expect(budi.getByTestId("annotations").locator("polyline")).toHaveCount(1);

  await budi.getByRole("button", { name: "Jeda" }).click();
  await expect(host.getByText("Budi sedang share (dijeda)")).toBeVisible();
  await budi.getByRole("button", { name: "Lanjutkan" }).click();

  await host.getByRole("button", { name: "Share Screen", exact: true }).click();
  await expect(host.getByText("Ini akan menghentikan share Budi.")).toBeVisible();
  await host.getByRole("button", { name: "Layar, window, atau tab" }).click();
  await expect(budi.getByText("Hana Host sedang share")).toBeVisible();
  await expectPlaying(budi, "[data-testid=share-video]");
  await host.getByRole("button", { name: "Stop share" }).click();
  await expect(budi.getByTestId("share-video")).toBeHidden();
});

test("reaksi, raise hand, pin lokal, dan spotlight untuk semua", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await budi.getByRole("button", { name: "Reactions" }).click();
  await budi.getByRole("button", { name: "Reaksi 🎉" }).click();
  await expect(tile(host, "Budi").getByTestId("reaction")).toHaveText("🎉");
  await expect(tile(host, "Budi").getByTestId("reaction")).toBeHidden({ timeout: 13_000 });

  await budi.getByRole("button", { name: "Reactions" }).click();
  await budi.getByRole("button", { name: /Raise hand/ }).click();
  await expect(tile(host, "Budi").getByTitle("Mengangkat tangan")).toBeVisible();
  await tileMenu(host, "Budi", "Turunkan tangan");
  await expect(tile(host, "Budi").getByTitle("Mengangkat tangan")).toBeHidden();

  await tileMenu(host, "Budi", "Pin di layar saya");
  await expect(tile(host, "Budi").getByLabel("Di-pin")).toBeVisible();
  await expect(tile(budi, "Budi").getByLabel("Di-pin")).toBeHidden();
  await tileMenu(host, "Budi", "Spotlight untuk semua");
  await expect(tile(budi, "Budi").getByLabel("Spotlight")).toBeVisible();
});

test("host menyerahkan peran saat keluar, reclaim, lalu mengakhiri rapat", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await host.getByRole("button", { name: "End" }).click();
  await host.getByRole("button", { name: "Leave meeting" }).click();
  await host.getByRole("button", { name: "Serahkan dan keluar" }).click();
  await expect(budi.getByRole("button", { name: "End" })).toBeVisible();

  await host.getByRole("button", { name: "Masuk lagi" }).click();
  await host.getByRole("button", { name: "Gabung" }).click();
  await expect(host.getByRole("button", { name: "Leave", exact: true })).toBeVisible();
  await tileMenu(host, "Hana Host", "Reclaim host");
  await host.getByRole("button", { name: "End" }).click();
  await host.getByRole("button", { name: "End meeting for all" }).click();
  await expect(budi.getByText("Rapat telah diakhiri")).toBeVisible();
});

test("refresh mempertahankan peran host dan riwayat chat", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await host.getByRole("button", { name: /^Chat/ }).click();
  await host.getByLabel("Tulis pesan").fill("Sebelum refresh");
  await host.getByLabel("Tulis pesan").press("Enter");
  await expect(host.getByTestId("chat-message")).toHaveCount(1);
  await host.reload();
  await host.getByRole("button", { name: "Gabung" }).click();
  await expect(host.getByRole("button", { name: "End" })).toBeVisible();
  await host.getByRole("button", { name: /^Chat/ }).click();
  await expect(host.getByTestId("chat-message")).toContainText(["Sebelum refresh"]);
  await expectPlaying(budi, tileVideo("Hana Host"));
});

test("suspend mematikan aktivitas peserta", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  const budi = await enter(browser, meeting, "Budi");
  await expectPlaying(host, tileVideo("Budi"));
  await host.getByRole("button", { name: "Host Tools" }).click();
  await host.getByRole("button", { name: "Suspend aktivitas peserta" }).click();
  await host.getByRole("dialog").getByRole("button", { name: "Suspend" }).click();
  await expect(budi.getByRole("button", { name: "Start Video" })).toBeVisible();
  await expect(budi.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
  await expect(budi.getByRole("button", { name: "Share Screen", exact: true })).toBeDisabled();
});

test("jam selalu 24 jam, juga di browser berbahasa Inggris", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "en-US" })).newPage();
  await signUp(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Schedule a meeting" }).click();
  await page.getByLabel("Topic").fill("Evening sync");
  await page.getByLabel("Start time").selectOption("21");
  await page.getByLabel("Start minute").selectOption("35");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/21:35/).first()).toBeVisible();
  await expect(page.getByText(/\d\s?(AM|PM)\b/)).toHaveCount(0);
});

test("link rapat bisa diklik dan dibagikan dari beranda maupun dari dalam rapat", async ({ browser, page }) => {
  await signUp(page);
  const response = await page.request.post("/api/meetings", {
    data: { topic: "Rapat & bagi", kind: "instant", options: { waitingRoom: false, e2ee: true } },
  });
  const { code, passcode } = await response.json();
  const key = "ABCDEFGHJKLMNPQRSTUV";
  await page.goto(`/j/${code}?pwd=${passcode}#key=${key}`);
  await page.getByLabel("Nama Anda").fill("Hana");
  await page.getByRole("button", { name: "Mulai rapat" }).click();
  await page.getByRole("button", { name: "Lainnya" }).click();
  await page.getByRole("button", { name: "Info rapat dan undangan" }).click();
  const share = page.getByRole("region", { name: "Bagikan link rapat" });
  const link = share.getByRole("link", { name: `/j/${code}` });
  await share.getByRole("button", { name: "Salin link" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await link.getAttribute("href"));

  // Kunci enkripsi ikut di link, tetapi tidak dikirim ke server WhatsApp.
  const whatsapp = new URL((await share.getByRole("link", { name: "WhatsApp" }).getAttribute("href"))!);
  expect(whatsapp.searchParams.get("text")).toContain(`/j/${code}?pwd=${passcode}`);
  expect(whatsapp.searchParams.get("text")).toContain("Rapat & bagi");
  expect(whatsapp.searchParams.get("text")).not.toContain(key);
  expect(await link.getAttribute("href")).toContain(`#key=${key}`);
  const email = (await share.getByRole("link", { name: "Email" }).getAttribute("href"))!;
  expect(new URLSearchParams(email.split("?")[1]).get("subject")).toBe("Rapat & bagi");

  const opened = page.waitForEvent("popup");
  await link.click();
  await expect((await opened).getByRole("heading", { name: "Rapat & bagi" })).toBeVisible();

  const home = await (await browser.newContext({ storageState: await page.context().storageState() })).newPage();
  await home.goto("/");
  await home.getByRole("button", { name: "Bagikan link Rapat & bagi" }).click();
  await expect(home.getByRole("region", { name: "Bagikan link rapat" }).getByRole("link", { name: `/j/${code}` })).toBeVisible();
});
