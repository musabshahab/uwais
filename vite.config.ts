import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import { serviceWorker } from "./vite-plugin-sw.ts";

export default defineConfig(({ mode, command }) => ({
  plugins: [cloudflare(), serviceWorker()],
  define: {
    // Tells an open page, above all a TV, that a new version of the site is out.
    __BUILD__: JSON.stringify(mode === "production" ? Date.now().toString(36) : "dev"),
    // Lets the admin page open without signing in. Not import.meta.env.DEV, which NODE_ENV=development turns on in a build too.
    __DEV_SERVER__: JSON.stringify(command === "serve"),
  },
  environments: {
    client: {
      build: {
        // TVs run old browsers: Chromium 68 is a 2020 LG set, 69 a 2020 Samsung.
        target: ["chrome68", "safari14"],
        // Safari on iPhones still needs prefixes that Safari on a Mac doesn’t.
        cssTarget: ["chrome68", "safari14", "ios14"],
        rolldownOptions: { input: ["index.html", "timetable.html", "ramadan.html", "tv.html", "admin.html", "404.html"] },
      },
    },
  },
}));
