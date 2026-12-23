import { cloudflareTest, readD1Migrations, type D1Migration } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// vite.config.ts is left out on purpose: its Cloudflare plugin runs a dev server, and these tests bring their own.
const define = { __BUILD__: JSON.stringify("test"), __DEV_SERVER__: "false" };

declare module "vitest" {
  interface ProvidedContext {
    migrations: D1Migration[];
  }
}

export default defineConfig({
  test: {
    projects: [
      {
        define,
        test: { name: "unit", environment: "node", include: ["test/{unit,client}/**/*.test.ts"] },
      },
      {
        define,
        // The Worker as cloudflare.config.ts describes it, with an empty database of its own.
        plugins: [cloudflareTest({ config: true })],
        test: {
          name: "worker",
          include: ["test/worker/**/*.test.ts"],
          setupFiles: ["test/worker/setup.ts"],
          // For the setup file: applyD1Migrations(env.DB, inject("migrations")).
          provide: { migrations: await readD1Migrations("migrations") },
        },
      },
    ],
  },
});
