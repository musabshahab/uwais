import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // The sky is slow to draw on a computer without a graphics card, such as the ones that check pull requests.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { baseURL: "http://127.0.0.1:8787", timezoneId: "Asia/Tokyo" },
  webServer: {
    command: "npm run dev -- --port 8787 --host 127.0.0.1", url: "http://127.0.0.1:8787/", reuseExistingServer: true,
    // Asked to stop, the dev server also stops what it has started. Killed, it leaves that running, and this never ends.
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
