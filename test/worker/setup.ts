import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, inject, vi } from "vitest";
import { staticFiles } from "./visitor.ts";

// The static files only exist once the site is built, so the tests bring their own.
env.ASSETS = staticFiles;

beforeAll(() => applyD1Migrations(env.DB, inject("migrations")));

beforeEach(async () => {
  // The version only ever goes up, also here, because the Worker remembers what it read for each version.
  await env.DB.batch([
    "DELETE FROM days",
    "DELETE FROM changes",
    "DELETE FROM notices",
    "DELETE FROM settings WHERE key = 'site'",
    "UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version'",
  ].map((sql) => env.DB.prepare(sql)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
