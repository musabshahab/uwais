import { Hono } from "hono";
import { plan } from "../shared/check.ts";
import { MAX_NOTICE, type Notice, type Site } from "../shared/site.ts";
import { FIELDS, addDays, isRealDate, pack, type DayPatch } from "../shared/times.ts";
import { signedIn } from "./access.ts";
import { adminPage } from "./pages.ts";
import { deleteNotice, inTurn, readChanges, readDays, readNotices, readSite, readVersion, saveNotice, saveStatements, siteStatements, undoChange } from "./db.ts";

type App = { Bindings: Env; Variables: { who: string } };

const MAX_BODY = 1_000_000;
const MAX_DAYS = 1500;
/** What someone is told whose save kept being overtaken by others. */
const BUSY = "Other people are saving at this moment, so nothing was saved. Try again.";

export const admin = new Hono<App>({ strict: false });

/** Everything under /admin needs a signed-in person, and every write must come from this site's own page. */
admin.use("*", async (c, next) => {
  // Only the dev server sets this. Every build has false here, whatever its settings, so the way in cannot ship.
  const who = __DEV_SERVER__ ? "you@localhost" : await signedIn(c.req.raw, c.env.ACCESS_TEAM_DOMAIN, c.env.ACCESS_AUD);
  if (!who) return c.text("You need to sign in to open this page.", 403);
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    if (c.req.header("origin") !== new URL(c.req.url).origin) return c.json({ error: "This request didn’t come from the admin page." }, 403);
    if (c.req.method !== "DELETE" && !c.req.header("content-type")?.startsWith("application/json")) return c.json({ error: "Expected JSON." }, 415);
    // A DELETE has no body, so browsers send no length with it.
    if (c.req.method !== "DELETE" && Number(c.req.header("content-length") ?? MAX_BODY + 1) > MAX_BODY) return c.json({ error: "That is too much to save at once." }, 413);
  }
  c.set("who", who);
  await next();
  c.header("cache-control", "no-store");
});

admin.get("/", (c) => adminPage(c));

admin.get("/api/state", async (c) => {
  const db = c.env.DB;
  const [version, days, site, notices, changes] = await Promise.all([
    readVersion(db), readDays(db, "0000-01-01", "9999-12-31"), readSite(db), readNotices(db), readChanges(db),
  ]);
  return c.json({ who: c.get("who"), version, days: [...days.values()].map(pack), site, notices, changes });
});

/** Saves an import or a hand edit. The page has already shown the person any warnings; errors are refused here too. */
admin.post("/api/days", async (c) => {
  const body = await c.req.json<{ what?: unknown; patches?: unknown }>().catch(() => null);
  const patches = readPatches(body?.patches);
  if (!body || !patches) return c.json({ error: "Those times couldn’t be read." }, 400);
  if (!patches.length) return c.json({ error: "There is nothing to save." }, 400);
  const dates = patches.map((p) => p.date).sort();
  // A day either side, so the first and last days are checked against their neighbours.
  const from = addDays(dates[0]!, -1), to = addDays(dates.at(-1)!, 1);
  const done = await inTurn(c.env.DB, async (save) => {
    const existing = await readDays(c.env.DB, from, to), result = plan(existing, patches);
    const errors = result.problems.filter((p) => p.level === "error");
    if (result.rows.length && !errors.length) await save(saveStatements(result, existing, c.get("who"), text(body.what, 120) || "Times changed", new Date()));
    return { result, errors };
  });
  if (!done) return c.json({ error: BUSY }, 409);
  const { result, errors } = done;
  if (errors.length) return c.json({ error: "Some of these times can’t be right, so nothing was saved.", problems: errors.slice(0, 50) }, 422);
  return c.json({ added: result.added.length, changed: result.changed.length, same: result.same.length });
});

admin.post("/api/undo", async (c) => {
  const body = await c.req.json<{ id?: unknown }>().catch(() => null);
  if (typeof body?.id !== "number") return c.json({ error: "Which change?" }, 400);
  const done = await undoChange(c.env.DB, body.id);
  if (done === null) return c.json({ error: BUSY }, 409);
  return done ? c.json({ ok: true }) : c.json({ error: "There has been another change since. Reload the page to see it." }, 409);
});

admin.put("/api/site", async (c) => {
  const sent = await c.req.json<Partial<Record<keyof Site, unknown>>>().catch(() => null);
  if (!sent) return c.json({ error: "Those details couldn’t be read." }, 400);
  const saved = await inTurn(c.env.DB, async (save) => {
    // The page sends only what was changed on it, so that two people can each change something.
    const b = { ...(await readSite(c.env.DB)), ...sent };
    const site: Site = {
      name: text(b.name, 60),
      address: text(b.address, 200),
      phone: text(b.phone, 40),
      email: text(b.email, 120),
      hijriShift: whole(b.hijriShift, -2, 2, 0),
      ramadan: day(b.ramadan) ?? "",
      quiet: whole(b.quiet, 0, 60, 2),
    };
    if (site.name) await save(siteStatements(site));
    return site;
  });
  if (!saved) return c.json({ error: BUSY }, 409);
  return saved.name ? c.json(saved) : c.json({ error: "The site needs a name." }, 400);
});

type Sent = Record<string, unknown> | null;
const readNotice = (b: Sent): Omit<Notice, "id"> | string => {
  const title = text(b?.title, 90);
  if (!b || !title) return "The announcement needs a title.";
  // Cutting it short could lose the time or the place at its end.
  if (text(b.body, 1e5).length > MAX_NOTICE) return `The text is too long. Shorten it to ${MAX_NOTICE.toLocaleString("en-GB")} characters.`;
  const from = day(b.from), until = day(b.until);
  if (from === undefined || until === undefined) return "One of the dates isn’t a real date.";
  if (from && until && until < from) return "The last day is before the first day.";
  const sky = (["dawn", "day", "sunset", "night"] as const).find((s) => s === b.sky) ?? "day";
  return { label: text(b.label, 40), title, body: text(b.body, MAX_NOTICE), tv: text(b.tv, 140), sky, from, until };
};

admin.post("/api/notices", async (c) => {
  const notice = readNotice(await c.req.json<Sent>().catch(() => null));
  if (typeof notice === "string") return c.json({ error: notice }, 400);
  await saveNotice(c.env.DB, { ...notice, id: null });
  return c.json({ ok: true });
});

admin.put("/api/notices/:id{[0-9]+}", async (c) => {
  const notice = readNotice(await c.req.json<Sent>().catch(() => null));
  if (typeof notice === "string") return c.json({ error: notice }, 400);
  const saved = await saveNotice(c.env.DB, { ...notice, id: Number(c.req.param("id")) });
  return saved ? c.json({ ok: true }) : c.json({ error: "This announcement has been deleted since you opened it. Add it again to keep it." }, 404);
});

admin.delete("/api/notices/:id{[0-9]+}", async (c) => {
  await deleteNotice(c.env.DB, Number(c.req.param("id")));
  return c.json({ ok: true });
});

admin.all("/api/*", (c) => c.json({ error: "Not found." }, 404));

/* ---------- reading what was sent ---------- */

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const whole = (v: unknown, min: number, max: number, other: number): number => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : other);
/** A date, null for none, undefined for nonsense. */
const day = (v: unknown): string | null | undefined => (v == null || v === "" ? null : typeof v === "string" && isRealDate(v) && v >= "2000" ? v : undefined);

function readPatches(value: unknown): DayPatch[] | null {
  if (!Array.isArray(value) || value.length > MAX_DAYS) return null;
  const out: DayPatch[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null) return null;
    const source = item as Record<string, unknown>;
    if (typeof source.date !== "string" || !isRealDate(source.date)) return null;
    const patch: DayPatch = { date: source.date };
    for (const f of FIELDS) {
      const v = source[f];
      if (v === undefined || v === null) continue;
      if (typeof v !== "number" || !Number.isInteger(v)) return null;
      patch[f] = v;
    }
    out.push(patch);
  }
  return out;
}
