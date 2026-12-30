import { defineConfig } from "@playwright/test";

// BASE_URL menguji server lain, misalnya hasil build di port berbeda.
const baseURL = process.env.BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  expect: { timeout: 15_000 },
  workers: 3,
  fullyParallel: true,
  use: {
    baseURL,
    // Tombol yang tidak ada harus gagal cepat, bukan menunggu sampai seluruh tes habis waktunya.
    actionTimeout: 15_000,
    channel: "chrome",
    // Tes memakai teks Indonesia; bahasa Inggris diuji di language.spec.ts.
    locale: "id-ID",
    viewport: { width: 1280, height: 800 },
    permissions: ["camera", "microphone", "clipboard-read", "clipboard-write"],
    trace: "retain-on-failure",
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--auto-select-desktop-capture-source=Entire screen",
      ],
    },
  },
  webServer: {
    command: "pnpm run dev",
    url: baseURL,
    reuseExistingServer: true,
    timeout: 60_000,
    // Server yang dinyalakan tes memakai database sendiri, dan tidak menyentuh Google Drive walau .env.local mengaturnya.
    env: {
      DATABASE_URL: "postgres://asway:asway-local-development-only@127.0.0.1:5433/asway_e2e",
      GOOGLE_DRIVE_ROOT_FOLDER: "",
      GOOGLE_DRIVE_KEY_FILE: "",
    },
  },
});
