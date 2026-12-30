import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Tes yang butuh Postgres sungguhan (`pnpm run dev:db`). */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["tests/integration/**/*.test.ts"] },
});
