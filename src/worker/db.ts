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

/**
 * Everything the public pages show, from the start of the month before last to the end of next year, which visitors can
 * turn to from December (see Timetable). Whole months, because the month page prints them.
 */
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

/** Goes first in a batch, and fails all of it when anything has been saved since `version` was read, because a setting can't be NULL. */
export const unlessOvertaken = (version: number): Statement =>
  ({ sql: "UPDATE settings SET value = CASE WHEN value = ? THEN value END WHERE key = 'version'", params: [String(version)] });
export const wasOvertaken = (error: unknown): boolean => error instanceof Error && error.message.includes("NOT NULL constraint failed: settings.value");

/** How often a save starts again before it gives up. Every time, someone else's save has gone through. */
const TURNS = 6;

/**
 * For a save that depends on what it has just read. If someone else saves in between, nothing is written and `work`
 * runs again from the start, or one of the two saves would be lost without a word. Null when it never got its turn.
 */
export async function inTurn<T>(db: D1Database, work: (save: (statements: Statement[]) => Promise<void>) => Promise<T>): Promise<T | null> {
  for (let turn = 0; turn < TURNS; turn++) {
    const version = await readVersion(db);
    try {
      return await work(async (statements) => void (await db.batch([unlessOvertaken(version), ...statements].map((s) => run(db, s)))));
    } catch (error) {
      if (!wasOvertaken(error)) throw error;
    }
  }
  return null;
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
export async function undoChange(db: D1Database, id: number): Promise<boolean | null> {
  return inTurn(db, async (save) => {
    const latest = await db.prepare("SELECT id, before FROM changes WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1").first<{ id: number; before: string }>();
    if (!latest || latest.id !== id) return false;
    const before = JSON.parse(latest.before) as Before;
    const were = before.filter((t): t is DayTuple => t.length > 1), gone = before.filter((t) => t.length === 1).map((t) => t[0]);
    await save([
      ...(were.length ? [upsert(were)] : []),
      ...(gone.length ? [{ sql: "DELETE FROM days WHERE date IN (SELECT value FROM json_each(?))", params: [JSON.stringify(gone)] }] : []),
      { sql: "UPDATE changes SET undone_at = ? WHERE id = ?", params: [new Date().toISOString(), id] },
      BUMP,
    ]);
    return true;
  });
}

export const siteStatements = (site: Site): Statement[] => [
  { sql: "INSERT INTO settings (key, value) VALUES ('site', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", params: [JSON.stringify(site)] },
  BUMP,
];

/**
 * False when the announcement to change is no longer there. Adding one that is there already, word for word, adds
 * nothing: that is someone trying again because the answer to the first time got lost.
 */
export async function saveNotice(db: D1Database, n: Omit<Notice, "id"> & { id: number | null }): Promise<boolean> {
  const values = [n.label, n.title, n.body, n.tv, n.sky, n.from, n.until];
  const [done] = await db.batch([
    n.id == null
      ? db.prepare("INSERT INTO notices (label, title, body, tv, sky, show_from, show_until) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE NOT EXISTS (SELECT 1 FROM notices " +
        "WHERE label = ?1 AND title = ?2 AND body = ?3 AND tv = ?4 AND sky = ?5 AND show_from IS ?6 AND show_until IS ?7)").bind(...values)
      : db.prepare("UPDATE notices SET label = ?, title = ?, body = ?, tv = ?, sky = ?, show_from = ?, show_until = ? WHERE id = ?").bind(...values, n.id),
    run(db, BUMP),
  ]);
  return done!.meta.changes > 0;
}

export async function deleteNotice(db: D1Database, id: number): Promise<void> {
  await db.batch([db.prepare("DELETE FROM notices WHERE id = ?").bind(id), run(db, BUMP)]);
}

