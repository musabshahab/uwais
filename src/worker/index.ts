import { Hono } from "hono";
import type { LivePayload } from "../shared/site.ts";
import { admin } from "./admin.ts";
import { readPayload } from "./db.ts";
import { notFoundPage, ramadanPage, timetablePage, todayPage, tvPage } from "./pages.ts";

const app = new Hono<{ Bindings: Env }>({ strict: false });

const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // The sky's colours are written straight onto elements.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  // The TV page shows itself in a frame while it fills the screen: see tv.ts.
  "frame-ancestors 'self'",
].join("; ");

app.use("*", async (c, next) => {
  await next();
  if (!__DEV_SERVER__) c.header("content-security-policy", POLICY);
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "strict-origin-when-cross-origin");
  c.header("permissions-policy", "camera=(), microphone=(), geolocation=()");
});

app.get("/", todayPage);
app.get("/timetable", timetablePage);
app.get("/ramadan", ramadanPage);
app.get("/tv", tvPage);

/** The same data as in the page. `?have=` lets an open page ask "anything new?" and get a tiny answer. */
app.get("/api/times", async (c) => {
  const payload = await readPayload(c.env.DB);
  c.header("cache-control", "no-store");
  const now = Date.now();
  if (c.req.query("have") === `${payload.version}-${payload.build}`) return c.json({ same: true, now });
  return c.json({ ...payload, now } satisfies LivePayload);
});

app.route("/admin", admin);

/** What stands under the icon on a phone, where about 12 characters fit: as many whole words as that allows. */
const shortName = (name: string): string => /^.{1,12}(?=\s|$)/.exec(name)?.[0] ?? name;

/** The installed app is called what the mosque calls itself. */
app.get("/manifest.webmanifest", async (c) => {
  // Asked for by address alone, so that a browser with an old copy doesn't get "not changed" back.
  const [file, { site }] = await Promise.all([c.env.ASSETS.fetch(new URL(c.req.url)), readPayload(c.env.DB)]);
  const manifest = { ...(await file.json<object>()), name: site.name, short_name: shortName(site.name) };
  return c.body(JSON.stringify(manifest), 200, { "content-type": "application/manifest+json", "cache-control": "no-cache" });
});

// Every other file. Even built ones come this way: a file that is missing for a moment, while a new version goes
// live, must be answered by the page below and not with "keep this for a year", which _headers says of that folder.
app.get("*", async (c) => {
  const { pathname } = new URL(c.req.url);
  // Each page has one address, and the raw HTML files behind them are not it.
  if (pathname.endsWith(".html") || pathname === "/404") return notFoundPage(c);
  const file = await c.env.ASSETS.fetch(c.req.raw);
  // 304 only says that the browser's own copy is still good.
  if (file.status === 404 || (file.status >= 300 && file.status < 400 && file.status !== 304)) return notFoundPage(c);
  return new Response(file.body, file);
});

app.onError((error, c) => {
  console.error(JSON.stringify({ event: "request_failed", path: c.req.path, message: error.message, stack: error.stack }));
  if (c.req.path.startsWith("/admin/api") || c.req.path.startsWith("/api")) return c.json({ error: "Something went wrong on the server. Please try again." }, 500);
  return c.text("Something went wrong. Please try again in a moment.", 500);
});

export default app;
