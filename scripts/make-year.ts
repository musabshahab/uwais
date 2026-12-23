/**
 * Makes the timetable of another year by the mosque's rules (scripts/timetable-rules.ts), as a file the admin page can import.
 *
 *   npm run make-year -- 2028 2028.csv
 *
 * The beginnings are those of the same dates in seed/2027.csv, moved to that year's clock changes. Ramadan is where the
 * Umm al-Qura calendar has it, so its first and last days can be one off from the moon.
 */

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { plan } from "../src/shared/check.ts";
import { hijri } from "../src/shared/hijri.ts";
import { mergeSheets, readCsv, readSheet } from "../src/shared/sheet.ts";
import { DAY_MS, FIELDS, LABEL, longDate, time24, toMs, type DayPatch, type DayRow } from "../src/shared/times.ts";
import { makeYear } from "./timetable-rules.ts";

const [year = "", file = `${year}.csv`] = process.argv.slice(2);
if (!/^20\d\d$/.test(year)) {
  console.error("Which year? For example: npm run make-year -- 2028 2028.csv");
  process.exit(1);
}
const source = await readFile(fileURLToPath(new URL("../seed/2027.csv", import.meta.url)), "utf8");
const from = new Map(plan(new Map(), mergeSheets([readSheet({ name: "2027", rows: readCsv(source) })]).patches).rows.map((r) => [r.date, r]));
const rows = makeYear(Number(year), from);

const HEAD = ["date", ...FIELDS.map((f) => (f === "jumuah" ? "jumuah jamaat" : f.replace("_", " ")))];
const cells = (r: DayRow): string[] => [r.date.split("-").reverse().join("/"), ...FIELDS.map((f) => (r[f] == null ? "" : time24(r[f])))];
await writeFile(file, [HEAD, ...rows.map(cells)].map((line) => line.join(",") + "\n").join(""));

console.log(`${file}: ${rows.length} days.`);
const fasts = (ms: number): boolean => hijri(ms).month === "Ramadan", ramadan = rows.map((r) => toMs(r.date)).filter(fasts);
const edges = ramadan.flatMap((ms) => [...(fasts(ms - DAY_MS) ? [] : [`starts on ${longDate(ms)}`]), ...(fasts(ms + DAY_MS) ? [] : [`ends on ${longDate(ms)}`])]);
if (edges.length) console.log(`Ramadan ${edges.join(", ")}. Check this against the moon.`);
const patches: DayPatch[] = rows.map(({ jumuah, ...row }) => ({ ...row, ...(jumuah != null && { jumuah }) }) as DayPatch);
const { problems } = plan(new Map(), patches);
for (const p of problems) console.log(`Worth a look: ${p.date}, ${LABEL[p.field]}: ${p.text}`);
