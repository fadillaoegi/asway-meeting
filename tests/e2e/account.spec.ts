import { expect, type Page } from "@playwright/test";
import { createMeeting, expectInside, signUp, test } from "./helpers";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function fillSignIn(page: Page, { email, password }: { email: string; password: string }) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await button(page, "Masuk").click();
}

test("daftar, jadwalkan, keluar, lalu masuk di browser lain dan rapatnya ikut", async ({ browser, page }) => {
  const account = { email: `${crypto.randomUUID()}@Contoh.test`, password: "rahasia-untuk-tes" };
  await page.goto("/");
  await expect(button(page, "Mulai rapat baru")).toHaveCount(0);
  await button(page, "Buat akun").click();
  await page.getByLabel("Nama").fill("Sari");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await button(page, "Buat akun").click();

  await button(page, "Jadwalkan rapat").click();
  await page.getByLabel("Topik").fill("Rapat Sari");
  await button(page, "Simpan").click();
  await button(page, "Tutup").click();
  await expect(page.getByText("Rapat Sari")).toBeVisible();

  await button(page, "Akun Sari").click();
  await button(page, "Keluar").click();
  await expect(button(page, "Masuk")).toBeVisible();
  await expect(page.getByText("Rapat Sari")).toHaveCount(0);

  const elsewhere = await (await browser.newContext()).newPage();
  await elsewhere.goto("/login");
  await fillSignIn(elsewhere, { ...account, password: "bukan-passwordnya" });
  await expect(elsewhere.getByText("Email atau password salah.")).toBeVisible();
  await fillSignIn(elsewhere, account);
  await expect(elsewhere.getByText("Rapat Sari")).toBeVisible();

  await elsewhere.goto("/register");
  await elsewhere.getByLabel("Nama").fill("Lain");
  await elsewhere.getByLabel("Email").fill(account.email.toLowerCase());
  await elsewhere.getByLabel("Password").fill(account.password);
  await button(elsewhere, "Buat akun").click();
  await expect(elsewhere.getByText("Email ini sudah terdaftar. Silakan masuk.")).toBeVisible();
});

test("host masuk dari halaman gabung, kembali ke rapatnya, dan kunci E2EE tidak sampai ke server", async ({
  browser,
  page,
}) => {
  const owner = await signUp(page);
  const response = await page.request.post("/api/meetings", {
    data: { topic: "Rapat uji", kind: "instant", options: { e2ee: true } },
  });
  const meeting = await response.json();
  const key = "ABCDEFGHJKLMNPQRSTUV";

  const host = await (await browser.newContext()).newPage();
  const sent: string[] = [];
  host.on("request", (r) => sent.push(r.url() + (r.postData() ?? "") + JSON.stringify(r.headers())));
  await host.goto(`/j/${meeting.code}?pwd=${meeting.passcode}#key=${key}`);
  await expect(button(host, "Gabung")).toBeVisible();
  await button(host, "Masuk").click();
  await fillSignIn(host, owner);
  await button(host, "Mulai rapat").click();
  await expectInside(host);
  await expect(button(host, "End")).toBeVisible();
  expect(sent.length).toBeGreaterThan(5);
  expect(sent.filter((text) => text.includes(key))).toEqual([]);
});

test("rapat hanya bisa dikelola pemiliknya", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const guest = await (await browser.newContext()).newPage();
  const other = await (await browser.newContext()).newPage();
  await signUp(other);

  const url = `/api/meetings/${meeting.code}`;
  for (const [visitor, status] of [
    [guest, 401],
    [other, 404],
  ] as const) {
    const answers = await Promise.all([
      visitor.request.patch(url, { data: { topic: "Diambil alih" } }),
      visitor.request.delete(url),
      visitor.request.get(`${url}/reports`),
      visitor.request.get(`${url}/preparation`),
      visitor.request.get(`${url}/recordings`),
    ]);
    expect(answers.map((answer) => answer.status())).toEqual([status, status, status, status, status]);
  }
  expect((await guest.request.get("/api/meetings")).status()).toBe(401);
  expect((await guest.request.post("/api/meetings", { data: { topic: "x", kind: "instant" } })).status()).toBe(401);
  expect(await (await other.request.get("/api/meetings")).json()).toEqual([]);
  const view = await (await guest.request.get(url)).json();
  expect(view).toMatchObject({ topic: "Rapat uji", viewer: "guest" });
  expect(view).not.toHaveProperty("passcode");
  expect(view).not.toHaveProperty("hostKey");
  expect((await page.request.patch(url, { data: { topic: "Baru" } })).ok()).toBe(true);
});
