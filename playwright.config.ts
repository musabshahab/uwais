import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  use: { baseURL: "http://127.0.0.1:8787", timezoneId: "Asia/Tokyo" },
  webServer: { command: "npm run dev -- --port 8787 --host 127.0.0.1", url: "http://127.0.0.1:8787/", reuseExistingServer: true },
});
