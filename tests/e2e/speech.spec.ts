import path from "node:path";
import { expect } from "@playwright/test";
import { createMeeting, enter, enterAsHost, expectInside, tile, test } from "./helpers";

test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${path.join(__dirname, "fixtures/speech.wav")}`,
    ],
  },
});

test("speaker view mengikuti orang yang bicara", async ({ browser, page }) => {
  const meeting = await createMeeting(page);
  const host = await enterAsHost(browser, meeting);
  await host.getByRole("button", { name: "Mute", exact: true }).click();
  const cici = await enter(browser, meeting, "Cici");
  await expectInside(cici);
  await cici.getByRole("button", { name: "Mute", exact: true }).click();
  const budi = await enter(browser, meeting, "Budi");
  await expectInside(budi);
  await host.getByRole("button", { name: "View" }).click();
  await host.getByRole("button", { name: "Speaker", exact: true }).click();
  const width = async (name: string) => (await tile(host, name).boundingBox())!.width;
  await expect.poll(async () => (await width("Budi")) > (await width("Cici"))).toBe(true);
  // Suaranya benar-benar diputar di sisi penerima.
  expect(
    await host.evaluate(() =>
      [...document.querySelectorAll("audio")].some((a) => !a.paused && a.srcObject !== null),
    ),
  ).toBe(true);
  await budi.getByRole("button", { name: "Mute", exact: true }).click();
  await cici.getByRole("button", { name: "Unmute", exact: true }).click();
  await expect.poll(async () => (await width("Cici")) > (await width("Budi"))).toBe(true);
});
