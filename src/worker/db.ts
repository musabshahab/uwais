import type { Plan } from "../shared/check.ts";
import { addMonths } from "../shared/month.ts";
import { DEFAULT_SITE, type Notice, type Payload, type Site } from "../shared/site.ts";
import { FIELDS, pack, toDate, ukClock, type DayRow, type DayTuple } from "../shared/times.ts";

export interface Statement {
  sql: string;
  params: (string | number | null)[];
}

const run = (db: D1Database, s: Statement): D1PreparedStatement => db.prepare(s.sql).bind(...s.params);

const COLUMNS = ["date", ...FIELDS].join(", ");

/* ---------- reading ---------- */

export async function readDays(db: D1Database, from: string, to: string): Promise<Map<string, DayRow>> {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM days WHERE date BETWEEN ? AND ? ORDER BY date`).bind(from, to).all<DayRow>();
  return new Map(results.map((r) => [r.date, r]));
}

export async function readSite(db: D1Database): Promise<Site> {
  const value = await db.prepare("SELECT value FROM settings WHERE key = 'site'").first<string>("value");
  return { ...DEFAULT_SITE, ...(value ? (JSON.parse(value) as Partial<Site>) : {}) };
}

export async function readNotices(db: D1Database): Promise<Notice[]> {
  const { results } = await db.prepare("SELECT id, label, title, body, tv, sky, show_from AS 'from', show_until AS 'until' FROM notices ORDER BY COALESCE(show_from, ''), id").all<Notice>();
  return results;
}

export async function readVersion(db: D1Database): Promise<number> {
  return Number(await db.prepare("SELECT value FROM settings WHERE key = 'version'").first<string>("value"));
}

// The same for every visitor and rebuilt whenever the version moves, so it is safe to keep between requests.
let kept: { key: string; payload: Payload } | undefined;

/** Everything the public pages show, from the start of the month before last to the end of next year. Whole months, because the month page prints them. */
export async function readPayload(db: D1Database): Promise<Payload> {
  const version = await readVersion(db);
  const now = ukClock(Date.now()).day, today = toDate(now);
  const key = `${version} ${today}`;
  if (kept?.key !== key) {
    const [days, site, notices] = await Promise.all([readDays(db, toDate(addMonths(now, -2)), `${new Date(now).getUTCFullYear() + 1}-12-31`), readSite(db), readNotices(db)]);
    kept = { key, payload: { version, build: __BUILD__, site, notices: notices.filter((n) => !n.until || n.until >= today), days: [...days.values()].map(pack) } };
  }
  return kept.payload;
}

/* ---------- writing ---------- */

const BUMP: Statement = { sql: "UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version'", params: [] };

function upsert(days: DayTuple[]): Statement {
  const picks = ["date", ...FIELDS].map((_, i) => `json_extract(value, '$[${i}]')`).join(", ");
  const sets = FIELDS.map((f) => `${f} = excluded.${f}`).join(", ");
  return {
    sql: `INSERT INTO days (${COLUMNS}) SELECT ${picks} FROM json_each(?) WHERE true ON CONFLICT (date) DO UPDATE SET ${sets}`,
    params: [JSON.stringify(days)],
  };
}

/** The days as they were: a day that did not exist is just its date. */
type Before = (DayTuple | [string])[];

/** The statements that save a plan. The load script runs the same ones. */
export function saveStatements(plan: Plan, existing: ReadonlyMap<string, DayRow>, who: string, what: string, at: Date): Statement[] {
  const before: Before = plan.rows.map((r) => {
    const old = existing.get(r.date);
    return old ? pack(old) : [r.date];
  });
  return [
    upsert(plan.rows.map(pack)),
    {
      sql: "INSERT INTO changes (at, who, what, added, changed, before) VALUES (?, ?, ?, ?, ?, ?)",
      params: [at.toISOString(), who, what, plan.added.length, plan.changed.length, JSON.stringify(before)],
    },
    // Undo only ever steps back through the latest changes, so old ones need not be kept.
    { sql: "DELETE FROM changes WHERE id <= (SELECT MAX(id) FROM changes) - 50", params: [] },
    BUMP,
  ];
}

export async function savePlan(db: D1Database, plan: Plan, existing: ReadonlyMap<string, DayRow>, who: string, what: string): Promise<void> {
  await db.batch(saveStatements(plan, existing, who, what, new Date()).map((s) => run(db, s)));
}

export interface Change {
  id: number;
  at: string;
  who: string;
  what: string;
  added: number;
  changed: number;
  undone_at: string | null;
}

export async function readChanges(db: D1Database): Promise<Change[]> {
  const { results } = await db.prepare("SELECT id, at, who, what, added, changed, undone_at FROM changes ORDER BY id DESC LIMIT 20").all<Change>();
  return results;
}

/** Puts the days back as they were before the latest change. False when `id` is no longer the latest. */
export async function undoChange(db: D1Database, id: number): Promise<boolean> {
  const latest = await db.prepare("SELECT id, before FROM changes WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1").first<{ id: number; before: string }>();
  if (!latest || latest.id !== id) return false;
  const before = JSON.parse(latest.before) as Before;
  const were = before.filter((t): t is DayTuple => t.length > 1), gone = before.filter((t) => t.length === 1).map((t) => t[0]);
  await db.batch([
    ...(were.length ? [run(db, upsert(were))] : []),
    ...(gone.length ? [db.prepare("DELETE FROM days WHERE date IN (SELECT value FROM json_each(?))").bind(JSON.stringify(gone))] : []),
    db.prepare("UPDATE changes SET undone_at = ? WHERE id = ?").bind(new Date().toISOString(), id),
    run(db, BUMP),
  ]);
  return true;
}

export async function saveSite(db: D1Database, site: Site): Promise<void> {
  await db.batch([
    db.prepare("INSERT INTO settings (key, value) VALUES ('site', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(site)),
    run(db, BUMP),
  ]);
}

/** False when the announcement to change is no longer there. */
export async function saveNotice(db: D1Database, n: Omit<Notice, "id"> & { id: number | null }): Promise<boolean> {
  const values = [n.label, n.title, n.body, n.tv, n.sky, n.from, n.until];
  const [done] = await db.batch([
    n.id == null
      ? db.prepare("INSERT INTO notices (label, title, body, tv, sky, show_from, show_until) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(...values)
      : db.prepare("UPDATE notices SET label = ?, title = ?, body = ?, tv = ?, sky = ?, show_from = ?, show_until = ? WHERE id = ?").bind(...values, n.id),
    run(db, BUMP),
  ]);
  return done!.meta.changes > 0;
}

export async function deleteNotice(db: D1Database, id: number): Promise<void> {
  await db.batch([db.prepare("DELETE FROM notices WHERE id = ?").bind(id), run(db, BUMP)]);
}

