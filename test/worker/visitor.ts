/** Calls the Worker the way a browser does, and signs people in the way Cloudflare Access does. */

import { env, exports } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { expect, vi } from "vitest";
import adminHtml from "../../admin.html?raw";
import lostHtml from "../../404.html?raw";
import todayHtml from "../../index.html?raw";
import monthHtml from "../../timetable.html?raw";
import ramadanHtml from "../../ramadan.html?raw";
import manifest from "../../public/manifest.webmanifest?raw";
import tvHtml from "../../tv.html?raw";
import type { Change } from "../../src/worker/db.ts";
import type { LivePayload, Notice, Site } from "../../src/shared/site.ts";
import { addDays, isFriday, pack, toMs, type DayPatch, type DayRow, type DayTuple } from "../../src/shared/times.ts";

export const ORIGIN = "https://uwais.test";
export const OFFICE = "office@uwais.test";

/* ---------- signing in ---------- */

const access = await generateKeyPair("RS256", { extractable: true });
export const PUBLIC_KEY: JWK = { ...(await exportJWK(access.publicKey)), kid: "test", alg: "RS256", use: "sig" };

interface Claims {
  email?: string;
  audience?: string | string[];
  issuer?: string;
  /** When it stops working, such as "1h" or "-1h". */
  expires?: string;
  key?: CryptoKey;
}

/** What Access puts in front of a request once someone has signed in. */
export function token({ email, audience = env.ACCESS_AUD, issuer = env.ACCESS_TEAM_DOMAIN, expires = "1h", key = access.privateKey }: Claims): Promise<string> {
  return new SignJWT(email === undefined ? {} : { email })
    .setProtectedHeader({ alg: "RS256", kid: PUBLIC_KEY.kid! })
    .setIssuer(issuer).setAudience(audience).setIssuedAt(Math.floor(Date.now() / 1000) - 7200).setExpirationTime(expires)
    .sign(key);
}

/**
 * Stands in for the address where Access publishes its keys, so that the Worker trusts the key made here.
 * The Worker shares this global with the tests. Anything else it might fetch fails the test.
 */
function publishKeys(): void {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== `${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`) throw new Error(`The Worker tried to fetch ${url}`);
    return Response.json({ keys: [PUBLIC_KEY] });
  });
}

/* ---------- the static files ---------- */

const FILES: Record<string, string> = {
  "/": todayHtml, "/timetable": monthHtml, "/ramadan": ramadanHtml, "/tv": tvHtml, "/admin": adminHtml, "/404": lostHtml,
  "/manifest.webmanifest": manifest, "/robots.txt": "User-agent: *",
};
const TAG = '"1"';

/** Answers as Cloudflare's static files do: by exact path, and with a bare 304 to a browser that has the file already. */
export const staticFiles = {
  fetch: async (input: RequestInfo | URL): Promise<Response> => {
    const request = new Request(input), file = FILES[new URL(request.url).pathname];
    if (file === undefined) return new Response(null, { status: 404 });
    if (request.headers.get("if-none-match") === TAG) return new Response(null, { status: 304, headers: { etag: TAG } });
    return new Response(file, { headers: { etag: TAG } });
  },
} as Fetcher;

/* ---------- requests ---------- */

export function get(path: string, headers: Record<string, string> = {}): Promise<Response> {
  return exports.default.fetch(new Request(ORIGIN + path, { headers, redirect: "manual" }));
}

/** A request as the admin page sends it, from someone signed in. Headers can be changed, or left out with null. */
export async function send(method: string, path: string, body?: unknown, changes: Record<string, string | null> = {}): Promise<Response> {
  publishKeys();
  const text = body === undefined || typeof body === "string" || body instanceof ReadableStream ? body : JSON.stringify(body);
  const headers = new Headers({ "cf-access-jwt-assertion": await token({ email: OFFICE }) });
  if (method !== "GET") headers.set("origin", ORIGIN);
  if (text !== undefined) headers.set("content-type", "application/json");
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  return exports.default.fetch(new Request(ORIGIN + path, { method, headers, body: text }));
}

export interface State {
  who: string;
  version: number;
  days: DayTuple[];
  site: Site;
  notices: Notice[];
  changes: Change[];
}

/** Everything the admin page sees. */
export async function state(): Promise<State> {
  const response = await send("GET", "/admin/api/state");
  expect(response.status).toBe(200);
  return response.json();
}

export const times = async (have = ""): Promise<LivePayload> => (await get(`/api/times${have && `?have=${have}`}`)).json();

/* ---------- a timetable ---------- */

/** A believable winter day. */
export function dayRow(date: string, changes: Omit<DayPatch, "date"> = {}): DayRow {
  return {
    date, fajr: 392, sunrise: 490, dhuhr: 726, asr: 830, maghrib: 945, isha: 1040,
    fajr_jamaat: 420, dhuhr_jamaat: 780, asr_jamaat: 855, maghrib_jamaat: 950, isha_jamaat: 1080,
    jumuah: isFriday(toMs(date)) ? 780 : null,
    ...changes,
  };
}

export const daysFrom = (date: string, count: number): DayRow[] => Array.from({ length: count }, (_, i) => dayRow(addDays(date, i)));

/** Saves days through the admin page and expects it to work. */
export async function save(patches: (DayPatch | DayRow)[], what = "Test"): Promise<{ added: number; changed: number; same: number }> {
  const response = await send("POST", "/admin/api/days", { what, patches });
  expect(response.status).toBe(200);
  return response.json();
}

export const packed = (rows: DayRow[]): DayTuple[] => rows.map(pack);
