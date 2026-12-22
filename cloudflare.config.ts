import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  accountId: "7b4128a5ffe662623828d498ec4fe376",
  worker: {
    name: "uwais",
    compatibilityDate: "2026-12-22",
    entrypoint,
    // The real domain is attached in the Cloudflare account, not here: the
    // deploy key may only change this Worker and its database.
    workersDev: true,
    previewUrls: false,
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.05 },
    },
    assets: {
      // The Worker writes today's times into every page. The other files go through it
      // too, so that one that is missing is never kept: see the end of src/worker/index.ts.
      runWorkerFirst: true,
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "none",
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ id: "ae9f75d9-5571-4aa6-8d86-2dc61d6f2341", name: "uwais" }),
      // Cloudflare Access guards /admin. Neither value is a secret.
      ACCESS_TEAM_DOMAIN: bindings.text("https://lab47x.cloudflareaccess.com"),
      ACCESS_AUD: bindings.text("4d4c992c694582258f9b036938436c0f4fcff38036d09a1eacb01bf2a91b39ab"),
    },
  },
});
