/**
 * Loads timetable files into the database, with the same rules and the same history as the admin page.
 *
 *   npm run load -- seed/2026-12.csv seed/2027.csv     the local database
 *   npm run load -- --remote "Timetable 2028.xlsx"     the real one
 *
 * With --dry-run it says what would change and saves nothing. It never asks anything:
 * whatever a person would have to decide stops it, and is better done on the admin page.
 */

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { FileProblem, openFile } from "../src/client/admin/files.ts";
import { openSheet } from "../src/client/admin/reading.ts";
import { plan, type Plan } from "../src/shared/check.ts";
import { mergeSheets, type SheetReading } from "../src/shared/sheet.ts";
import { BEGINS, FIELDS, JAMAAT, LABEL, addDays, formatDay, time24, toMs, unpack, type DayTuple, type Field } from "../src/shared/times.ts";
import { saveStatements, unlessOvertaken, wasOvertaken, type Statement } from "../src/worker/db.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/**
 * `cf` only takes a query as an argument, and Linux allows an argument 128 KB.
 * Changing 400 days takes less than half of that, and a year stays one entry in the history.
 */
const DAYS_AT_ONCE = 400;

/** Stops with a message for the person, not a stack trace. */
class Stop extends Error {}

async function main(): Promise<void> {
  const { values, positionals: files } = readArguments();
  if (!files.length) throw new Stop("Which files? For example: npm run load -- seed/2027.csv");

  const { patches, conflicts } = mergeSheets(await readFiles(files));
  if (conflicts.length) {
    throw new Stop(`The sheets don’t agree, so nothing was saved:\n${list(conflicts.map((c) =>
      `${ukDate(c.date)}, ${LABEL[c.field]}: ${c.says.map((s) => `${time24(s.minutes)} in “${s.sheet}”`).join(", ")}`))}`);
  }
  if (!patches.length) throw new Stop("There are no days with times in these files.");

  const query = await database(values.remote);
  // A day either side too, so that the first and last days are checked against their neighbours.
  const [found, versions] = await query([{
    sql: `SELECT date, ${FIELDS.join(", ")} FROM days WHERE date BETWEEN ? AND ?`,
    params: [addDays(patches[0]!.date, -1), addDays(patches.at(-1)!.date, 1)],
  }, { sql: "SELECT value FROM settings WHERE key = 'version'", params: [] }]);
  const existing = new Map((found as DayTuple[]).map((tuple) => [tuple[0], unpack(tuple)]));
  let version = Number(versions![0]![0]);
  const result = plan(existing, patches);

  console.log(`${days(patches.length)}, from ${ukDate(patches[0]!.date)} to ${ukDate(patches.at(-1)!.date)}.`);
  console.log(`${result.added.length} new, ${result.changed.length} changed, ${result.same.length} already the same.`);
  const errors = result.problems.filter((p) => p.level === "error"), warnings = result.problems.filter((p) => p.level === "warning");
  if (warnings.length) console.log(`Worth a look:\n${list(byText(warnings.map((p) => ({ where: ukDate(p.date), text: p.text }))))}`);
  if (errors.length) throw new Stop(`Some of these times can’t be right, so nothing was saved:\n${list(byText(errors.map((p) => ({ where: ukDate(p.date), text: p.text }))))}`);

  if (!result.rows.length) return console.log("There is nothing to change.");
  if (values["dry-run"]) return console.log("This was a dry run, so nothing was saved.");
  const what = `Imported ${files.map((file) => basename(file)).join(", ")}`.slice(0, 120);
  // Each part moves the version on by one. If it has moved any further, someone has used the admin page in the meantime.
  for (const part of parts(result)) await query([unlessOvertaken(version++), ...saveStatements(part, existing, "the load command", what, new Date())]);
  console.log(`Saved to the ${values.remote ? "real" : "local"} database.`);
}

function readArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { remote: { type: "boolean", default: false }, "dry-run": { type: "boolean", default: false } },
    });
  } catch (error) {
    throw new Stop((error as Error).message);
  }
}

/** Reads every sheet, prints what was found in it, and stops if any of it is unclear. */
async function readFiles(files: string[]): Promise<SheetReading[]> {
  const readings: SheetReading[] = [], errors: string[] = [];
  for (const file of files) {
    const bytes = await readFile(file).catch(() => { throw new Stop(`There is no file called ${file}.`); });
    console.log(basename(file));
    const sheets = await openFile(new File([bytes], basename(file)));
    for (const { reading, asks } of sheets.map((sheet) => openSheet(basename(file), sheet))) {
      const { name, readable, sure, columns, patches, problems } = reading;
      if (!readable) {
        console.log(`  “${name}” has no dates with prayer times, so it is left out.`);
        continue;
      }
      const holds = (label: string, fields: readonly Field[]): string[] => (columns.some((c) => fields.includes(c.field)) ? [label] : []);
      const kinds = [...holds("beginning times", BEGINS), ...holds("Jama’ah times", JAMAAT), ...holds("Jumu’ah", ["jumuah"])];
      console.log(`  “${name}”: ${days(patches.length)}, with ${kinds.join(", ")}.`);
      if (!sure) errors.push(`“${name}” doesn’t say if its times are when prayers begin or Jama’ah times. Put “Athan” or “Iqamah” in its name.`);
      if (asks.order) {
        errors.push(`“${name}” has dates like ${asks.order.written}, which is ${ukDate(asks.order.dmy)} with the day first and ${ukDate(asks.order.mdy)} with the month first. Write them like ${asks.order.dmy}.`);
      }
      const say = (level: "error" | "warning"): string[] => byText(problems.filter((p) => p.level === level).map((p) => ({ where: p.cell, text: p.text }))).map((line) => `“${name}” ${line}`);
      errors.push(...say("error"));
      const warnings = say("warning");
      if (warnings.length) console.log(`Worth a look:\n${list(warnings)}`);
      readings.push(reading);
    }
  }
  if (errors.length) throw new Stop(`Some of this couldn’t be read, so nothing was saved:\n${list(errors)}`);
  return readings;
}

/* ---------- the database ---------- */

type Query = (statements: Statement[]) => Promise<unknown[][][]>;

/** Runs statements through `cf`, all of them or none, and gives back the rows of each. */
async function database(remote: boolean): Promise<Query> {
  const config = await readFile(`${ROOT}/cloudflare.config.ts`, "utf8");
  const id = /bindings\.d1\(\{\s*id:\s*"([0-9a-f-]{36})"/.exec(config)?.[1];
  if (!id) throw new Stop("cloudflare.config.ts doesn’t name a D1 database.");
  return async (statements) => {
    // The D1 API takes every value as text. The columns turn them back into numbers.
    const body = JSON.stringify({ batch: statements.map(({ sql, params }) => ({ sql, params: params.map(String) })) });
    const args = [`${ROOT}/node_modules/cf/bin/cf`, "d1", "raw", id, ...(remote ? [] : ["--local"]), "--quiet", "--body", body];
    const { stdout } = await promisify(execFile)(process.execPath, args, { cwd: ROOT, maxBuffer: 1e8 }).catch((error: Error & { stderr?: string }) => {
      if (wasOvertaken(error)) throw new Stop("Someone saved something at the same time, so nothing more was saved. Run this again.");
      const hint = remote ? "" : "\nIf the local database is new, run npm run db:local first.";
      throw new Stop(`The database refused, so nothing more was saved.\n${(error.stderr || error.message).trim().slice(0, 1000)}${hint}`);
    });
    return (JSON.parse(stdout) as { results: { rows: unknown[][] } }[]).map((r) => r.results.rows);
  };
}

function* parts(whole: Plan): Generator<Plan> {
  for (let i = 0; i < whole.rows.length; i += DAYS_AT_ONCE) {
    const rows = whole.rows.slice(i, i + DAYS_AT_ONCE), dates = new Set(rows.map((r) => r.date));
    yield { ...whole, rows, added: whole.added.filter((d) => dates.has(d)), changed: whole.changed.filter((d) => dates.has(d)) };
  }
}

/* ---------- writing it down ---------- */

const days = (n: number): string => `${n} day${n === 1 ? "" : "s"}`;
const ukDate = (date: string): string => formatDay(toMs(date), { day: "numeric", month: "long", year: "numeric" });

/** The same problem on many days or cells takes one line. */
function byText(problems: { where: string; text: string }[]): string[] {
  const places = new Map<string, string[]>();
  for (const { where, text } of problems) places.set(text, [...(places.get(text) ?? []), where]);
  return [...places].map(([text, [first, ...more]]) => `${first}${more.length ? ` and ${more.length} more` : ""}: ${text}`);
}

const LINES = 20;
const list = (lines: string[]): string =>
  [...lines.slice(0, LINES), ...(lines.length > LINES ? [`and ${lines.length - LINES} more`] : [])].map((line) => `  ${line}`).join("\n");

try {
  await main();
} catch (error) {
  if (!(error instanceof Stop || error instanceof FileProblem)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
