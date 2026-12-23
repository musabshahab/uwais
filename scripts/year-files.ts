/**
 * Makes the two spreadsheets of a year from seed/<year>.csv, for sending on and for importing elsewhere.
 *
 *   npm run year-files -- 2028
 *
 * “Prayer timetable 2028.xlsx” has the three sheets of the mosque's own file. “timetable-2028-both.xlsx” is the mosque's
 * import template for other systems, filled in. That one has no place for Jumu’ah. They go to calendar/, or to a folder named after the year.
 */

import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import writeWorkbook from "write-excel-file/node";
import { plan } from "../src/shared/check.ts";
import { hijri } from "../src/shared/hijri.ts";
import { mergeSheets, readCsv, readSheet } from "../src/shared/sheet.ts";
import { BEGINS, JAMAAT, formatDay, time24, toMs, type DayRow, type Field } from "../src/shared/times.ts";

const FONT = { fontFamily: "Calibri", fontSize: 11 };

/* ---------- the mosque's own file ---------- */

// The names as the mosque's file writes them.
const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const MONTHS: Record<string, string> = {
  Muharram: "محرّم", Safar: "صفر", "Rabi al-Awwal": "ربيع الأوّل", "Rabi al-Thani": "ربيع الآخر", "Jumada al-Ula": "جمادى الأولى", "Jumada al-Thani": "جمادى الآخرة",
  Rajab: "رجب", Shaban: "شعبان", Ramadan: "رمضان", Shawwal: "شوّال", "Dhul Qadah": "ذو القعدة", "Dhul Hijjah": "ذو الحجّة",
};

/** الجمعة 23 رجب 1448 */
function hijriArabic(ms: number): string {
  const { day, month, year } = hijri(ms);
  return `${WEEKDAYS[new Date(ms).getUTCDay()]} ${day} ${MONTHS[month]} ${year}`;
}

type Column = [heading: string, from: Field | "date" | "hijri", width?: number];

const begins: Column[] = BEGINS.map((f) => [f, f]);
const jamaat = (after: string, width?: number): Column[] => JAMAAT.map((f) => [f.replace("_jamaat", after), f, width]);
const WIDE = 15.7;
const OWN: [sheet: string, columns: Column[]][] = [
  ["Athan with overwrite", [["date", "date", 10.7], ...begins, ...jamaat(" jamaat", WIDE), ["jumuah jamaat", "jumuah", WIDE]]],
  ["Athan without overwrite", [["date", "date"], ...begins, ["jumuah", "jumuah"], ["hijri", "hijri"], ...jamaat(" jamaat", WIDE)]],
  // On this sheet the plain names are the Jama’ah times.
  ["Iqamah", [["date", "date"], ...jamaat(""), ["jumuah", "jumuah"], ["hijri", "hijri"]]],
];

function cell(row: DayRow, from: Column[1]): string | null {
  if (from === "date") return formatDay(toMs(row.date), { day: "2-digit", month: "2-digit", year: "numeric" });
  if (from === "hijri") return hijriArabic(toMs(row.date));
  const minutes = row[from];
  return minutes == null ? null : time24(minutes);
}

export const ownSheets = (rows: readonly DayRow[]) => OWN.map(([sheet, columns]) => ({
  sheet,
  columns: columns.map(([, , width]) => (width ? { width } : {})),
  data: [columns.map(([heading]) => heading), ...rows.map((row) => columns.map(([, from]) => cell(row, from)))],
}));

/* ---------- the import template ---------- */

const NAMES = { fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" };

/** Dates are real dates and times are text, as in the filled template for 2027. */
export function templateSheet(year: string, rows: readonly DayRow[]) {
  const columns = BEGINS.flatMap((f): [string, Field][] => (f === "sunrise" ? [["Sunrise", f]] : [[`${NAMES[f]} Adhan`, f], [`${NAMES[f]} Iqamah`, `${f}_jamaat`]]));
  return {
    sheet: year,
    stickyRowsCount: 1,
    columns: [{ width: 12 }, ...columns.map(() => ({ width: 15 }))],
    data: [
      ["Date", ...columns.map(([heading]) => heading)].map((value) => ({ value, fontWeight: "bold" as const })),
      ...rows.map((row) => [{ value: new Date(toMs(row.date)), type: Date, format: "yyyy-mm-dd" }, ...columns.map(([, f]) => (row[f] == null ? null : time24(row[f])))]),
    ],
  };
}

/* ---------- writing them ---------- */

export function readYear(csv: string, name: string): DayRow[] {
  return plan(new Map(), mergeSheets([readSheet({ name, rows: readCsv(csv) })]).patches).rows;
}

async function main(year = "", folder = "calendar"): Promise<void> {
  if (!/^20\d\d$/.test(year)) throw new Error("Which year? For example: npm run year-files -- 2028");
  const rows = readYear(await readFile(fileURLToPath(new URL(`../seed/${year}.csv`, import.meta.url)), "utf8"), year);
  await mkdir(folder, { recursive: true });
  const own = join(folder, `Prayer timetable ${year}.xlsx`), template = join(folder, `timetable-${year}-both.xlsx`);
  await writeWorkbook(ownSheets(rows), FONT).toFile(own);
  await writeWorkbook([templateSheet(year, rows)], FONT).toFile(template);
  console.log(`${rows.length} days in ${own} and ${template}.`);
}

if (import.meta.main) {
  await main(...process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
