/**
 * Reading a timetable out of a spreadsheet, whatever its layout.
 * Used by the admin page and by scripts/load-timetable.ts.
 */

import { DAY_MS, FIELDS, LABEL, isFriday, isRealDate, toMs, type Begin, type DayPatch, type Field, type Minutes } from "./times.ts";

/** A cell as the CSV or Excel reader gives it. */
export type Cell = string | number | boolean | Date | null | undefined;

export interface SheetInput {
  /** The sheet's name, or the file's name for a CSV. */
  name: string;
  rows: Cell[][];
}

/** What plain columns such as "Fajr" or "Asr" hold, when nothing in the heading says. */
export type Meaning = "begins" | "jamaat";
export type DateOrder = "dmy" | "mdy";

export interface SheetProblem {
  /** An error is a cell that could not be read. A warning is worth a look. */
  level: "error" | "warning";
  /** Where, as Excel would say it: "C14". Empty for the whole sheet. */
  cell: string;
  text: string;
}

export interface SheetReading {
  name: string;
  /** False when no date column or no prayer column was found, such as a notes sheet. */
  readable: boolean;
  meaning: Meaning;
  /** False when `meaning` is only a guess that the person should confirm. */
  sure: boolean;
  columns: { heading: string; field: Field }[];
  /** Headings that were not recognised, such as "hijri". */
  ignored: string[];
  patches: DayPatch[];
  problems: SheetProblem[];
}

export interface SheetOptions {
  meaning?: Meaning;
  dateOrder?: DateOrder;
  /** Year for dates written without one, such as "22 Dec". */
  year?: number;
}

export interface Conflict {
  date: string;
  field: Field;
  /** What each sheet says, in minutes after midnight. */
  says: { sheet: string; minutes: number }[];
}

export interface Merged {
  patches: DayPatch[];
  conflicts: Conflict[];
}

export function readSheet(sheet: SheetInput, options: SheetOptions = {}): SheetReading {
  const { name, rows } = sheet;
  const found = findHeading(rows);
  if (!found) return { name, readable: false, meaning: "begins", sure: false, columns: [], ignored: [], patches: [], problems: [] };

  const { meaning, sure } = decideMeaning(found.columns, name, rows.slice(0, found.top).flat().map(show).join(" "), options.meaning);
  const problems: SheetProblem[] = [];
  const say = (level: SheetProblem["level"], cell: string, text: string): void => void problems.push({ level, cell, text });

  const used = pickColumns(found.columns, meaning, (field, kept, left) => {
    found.ignored.push({ ...left, explained: true });
    // "Jumu’ah Athan" beside "Jumu’ah Jamaat" is clear enough.
    if (field === "jumuah" && rank(kept) !== rank(left)) return;
    say("warning", cellName(found.below - 1, left.index),
      `“${kept.heading}” and “${left.heading}” both hold ${LABEL[field]} times. “${kept.heading}” (column ${letters(kept.index)}) is used. ` +
      `If that is the wrong one, delete column ${letters(kept.index)} and choose the file again.`);
  });
  const below = rows.slice(found.below);
  const times = used.map(({ column }) => readColumn(column.prayer, below.map((row) => row[column.index])));
  const dates = readDates(below.map((row) => row[found.date]), name, options, (i, text) => say("warning", cellName(found.below + i, found.date), text));

  for (const { index, heading, explained } of found.ignored) {
    const words = simple(heading), cells = below.map((row) => row[index]).filter((cell) => !isBlank(cell));
    if (explained || !cells.length || (!SAYS_JAMAAT.test(words) && (NOT_SHOWN.test(words) || cells.filter((cell) => readClock(cell, false)).length * 2 <= cells.length))) continue;
    say("warning", cellName(found.below - 1, index),
      `“${heading}” isn’t used, because it isn’t clear which prayer it is for. If the site needs it, put the prayer in the heading, such as “Fajr Jama’ah”, and choose the file again.`);
  }

  const days = new Map<string, { patch: DayPatch; row: number }>();
  /** The days each column has something for, whether or not it could be read. */
  const filled = used.map(() => new Set<string>());
  let yearless = false;
  below.forEach((row, i) => {
    const r = found.below + i, date = dates[i];
    // Month titles, notes and repeated headings hold no times, and are not days.
    if (!times.some((column) => column[i] != null) && (!date || times.every((column) => column[i] === undefined))) return;
    if (!date) {
      const cell = row[found.date];
      return say("error", cellName(r, found.date), isBlank(cell) ? "This row has times but no date." : `“${show(cell)}” isn’t a date. Write it like 22/12/2026.`);
    }
    if (!date.iso) {
      if (yearless) return;
      yearless = true;
      return say("error", cellName(r, found.date), `The year is missing: this sheet has dates like “${show(row[found.date])}”. Write them like 22/12/2026, or put the year in the sheet’s name.`);
    }
    if (!isRealDate(date.iso)) {
      const how = date.open ? ` when it is read as ${date.order === "mdy" ? "month, day" : "day, month"}, year` : "";
      return say("error", cellName(r, found.date), `“${show(row[found.date])}” isn’t a real date${how}.`);
    }

    const earlier = days.get(date.iso);
    const patch: DayPatch = earlier?.patch ?? { date: date.iso };
    let differs = false;
    used.forEach(({ field, column }, c) => {
      const minutes = times[c]![i];
      if (minutes !== undefined) filled[c]!.add(date.iso!);
      if (minutes === null) say("error", cellName(r, column.index), `“${show(row[column.index])}” isn’t a time. Write it as a clock time, such as 19:45.`);
      if (minutes == null) return;
      if (earlier && patch[field] !== undefined && patch[field] !== minutes) differs = true;
      else patch[field] = minutes;
    });
    if (differs) say("error", cellName(r, found.date), `${date.iso.split("-").reverse().join("/")} is here twice, in rows ${earlier!.row} and ${r + 1}, with different times. Correct one of them, or delete it.`);
    if (!earlier) days.set(date.iso, { patch, row: r + 1 });
  });

  // A merged cell, or a formula that failed, looks just like a blank one.
  used.forEach(({ field, column }, c) => {
    const all = [...days.keys()].filter((date) => field !== "jumuah" || isFriday(toMs(date))), blank = all.filter((date) => !filled[c]!.has(date)).length;
    if (!blank || blank === all.length) return;
    say("warning", cellName(found.below - 1, column.index),
      `“${column.heading}” is empty on ${blank} of the ${all.length} ${field === "jumuah" ? "Fridays" : "days"} here. Days that are saved already keep the time they have.`);
  });

  return {
    name, readable: true, meaning, sure,
    columns: used.map(({ field, column }) => ({ heading: column.heading, field })),
    ignored: found.ignored.map(({ heading }) => heading),
    patches: dropDailyJumuah([...days.values()].map((d) => d.patch)),
    problems,
  };
}

/** Some files fill the Jumu’ah column on every day. Then only the Fridays mean anything. */
function dropDailyJumuah(patches: DayPatch[]): DayPatch[] {
  const filled = patches.filter((p) => p.jumuah !== undefined), fridays = filled.filter((p) => isFriday(toMs(p.date))).length;
  // One other day among the Fridays is a slip in its date, and is left for the check to point out.
  if (fridays && filled.length - fridays >= fridays * 3) {
    for (const p of patches) if (!isFriday(toMs(p.date))) delete p.jumuah;
  }
  return patches.filter((p) => Object.keys(p).length > 1);
}

/* ---------- cells ---------- */

function letters(column: number): string {
  return (column >= 26 ? letters(Math.floor(column / 26) - 1) : "") + String.fromCharCode(65 + (column % 26));
}
const cellName = (row: number, column: number): string => letters(column) + (row + 1);

const BLANK = /^(?:[-–—−.\s]*|n\/?a)$/i;
const isBlank = (cell: Cell): boolean => cell == null || (typeof cell === "string" && BLANK.test(cell));

/** A cell's text on one line, short enough to quote. */
function show(cell: Cell): string {
  if (cell == null) return "";
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? "" : cell.toISOString().slice(0, 10).split("-").reverse().join("/");
  const text = String(cell).replace(/\s+/g, " ").trim();
  return text.length > 60 ? text.slice(0, 59) + "…" : text;
}

/* ---------- what a heading means ---------- */

type Prayer = Begin | "jumuah";

/** Spellings met in mosque timetables, once they have been through `simple`. The Arabic is for bilingual sheets. */
const PRAYERS: [Prayer, RegExp][] = [
  ["fajr", /\bfaj[aei]?r|\bsub[ua]?h\b(?!.{0,3}sad)|فجر/],
  ["sunrise", /\bsun ?rise|\bsh(?:u|o|ou)r(?:u+|o+|ou)[qk]|شروق/],
  ["dhuhr", /\b(?:dh|d|th|zh?)[uo]h+[aou]?r|\b[dz]hur\b|ظهر/],
  ["asr", /\bas[ae]?r|عصر/],
  ["maghrib", /\bm[au]gh?a?r[ie]b|مغرب/],
  ["isha", /\b[ie]sha|عشاء/],
  // Not Jumada, which is a month.
  ["jumuah", /\bjum+ ?[ou]? ?[ao]+(?!d)|جمعة/],
];

/** Other names for the moment a prayer begins. */
const ALIASES: [Prayer, RegExp][] = [
  ["fajr", /\bs[aeu]h[ou]*r|\bsub[ua]?h.{0,3}sad/],
  ["maghrib", /\bsun ?set|\bift[ae]r/],
];
const ASR_KIND = /\bmi(?:th|s|t)h?[aei]?l|\bhanaf|\bshafi/;

const SAYS_JAMAAT = /\bjam+a+ ?a*[th]|\b[ia][qk]a+m|\bcongregation|جماعة|اقامة/;
const SAYS_BEGINS = /\bbeg[aiu]n|\bstart|\ba(?:dh|th|z|d)h?a+n|اذان/;
const SALAH = /\bsala[ht]|\bprayer|\bnamaz/;
const KHUTBAH = /\bkh[uo]tb|خطبة/;
const ENDS = /\bends?\b|\bfinish/;
/** Times that many timetables have and this site doesn’t show, so nobody needs telling that they are left out. */
const NOT_SHOWN = /\bzaw|\bishr|\bimsa|\bduh|\bdoh|\bchas|\bmid|\btahaj|\bthird|\bnoon|\bzenith|\bkh[uo]tb|\bends?\b|\bfinish|\bmakr|\bforbid|\bday ?l|\bsun|\bmoon/;

const DATE = /\bdates?\b|\bgregorian\b|تاريخ/;
const ISLAMIC_DATE = /\bhij|\bislam|\barab|\bmuslim|\blunar|هجري/;

/** Lower-case words with single spaces and no accents or apostrophes: "Fajr_Jamā‘at" becomes "fajr jamaat". */
function simple(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\p{M}'’‘`´ʿʾʼʻ]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const prayerIn = (words: string): Prayer | undefined => PRAYERS.find(([, spelling]) => spelling.test(words))?.[0];
// "Jamaat starts" is about the jamaat, so that is looked for first.
const meaningIn = (words: string): Meaning | undefined => (SAYS_JAMAAT.test(words) ? "jamaat" : SAYS_BEGINS.test(words) ? "begins" : undefined);

interface Column {
  index: number;
  heading: string;
  prayer: Prayer;
  /** What the heading says the times are, if it does. */
  says: Meaning | undefined;
  /** Goes by something other than the prayer's plain name, such as "Sehri ends" or "Asr 2nd Mithl". */
  alias: boolean;
}

function readHeading(words: string): Pick<Column, "prayer" | "says" | "alias"> | undefined {
  if (KHUTBAH.test(words)) return undefined;
  const prayer = prayerIn(words), other = ALIASES.find(([, spelling]) => spelling.test(words))?.[0];
  const says = meaningIn(words) ?? (other ? "begins" : undefined);
  if (!prayer) return other && { prayer: other, says, alias: true };
  // "Fajr ends" is sunrise and "Isha ends" is midnight. Only "Sehri ends" is when a prayer begins.
  if (ENDS.test(words) && !other) return undefined;
  if (prayer === "asr" && !says && ASR_KIND.test(words)) return { prayer, says: "begins", alias: true };
  return { prayer, says, alias: false };
}

/* ---------- finding the headings ---------- */

interface Headings {
  date: number;
  columns: Column[];
  ignored: { index: number; heading: string; /** The person has been told why. */ explained?: boolean }[];
}

const HEADING_ROWS = 30;

/** `top` is the first heading row, and `below` the first row under the headings. */
function findHeading(rows: Cell[][]): (Headings & { top: number; below: number }) | undefined {
  for (let r = 0; r < Math.min(rows.length, HEADING_ROWS); r++) {
    const row = rows[r]!, next = rows[r + 1];
    const two = next !== undefined && isLabels(row) && isLabels(next);
    const found = two ? readHeadings(next, row) : readHeadings(row);
    if (found.date >= 0 && found.columns.length) return { ...found, top: r, below: r + (two ? 2 : 1) };
  }
  return undefined;
}

/** Whether a row can be one of a pair of heading rows: at least two cells that belong in a heading, and no times. */
function isLabels(row: Cell[]): boolean {
  if (row.some((cell) => readClock(cell, false))) return false;
  const labels = row.map((cell) => simple(show(cell))).filter((words) => prayerIn(words) ?? meaningIn(words) ?? (ASR_KIND.test(words) || DATE.test(words)));
  return labels.length >= 2;
}

/** Reads a row of headings, with the row of groups above it if there is one: "Fajr" over "Begins" and "Jamaat", or the other way round. */
function readHeadings(row: Cell[], groups: Cell[] = []): Headings {
  const columns: Column[] = [], ignored: Headings["ignored"] = [];
  let date = -1, group = "";
  for (let index = 0; index < Math.max(row.length, groups.length); index++) {
    const own = show(row[index]), above = show(groups[index]);
    // A merged cell has its text in its first column only, so the columns after it belong to it too.
    if (above) group = above;
    if (!own && !above) continue;
    const heading = joinHeading(group, above !== "", own), words = simple(heading);
    if (date < 0 && DATE.test(words) && !ISLAMIC_DATE.test(words)) {
      date = index;
      continue;
    }
    const found = readHeading(words) ?? besideItsPrayer(words, columns);
    if (found) columns.push({ index, heading, ...found });
    else ignored.push({ index, heading });
  }
  return { date, columns, ignored };
}

/** In "Fajr, Jamaat, Sunrise, Zuhr, Jamaat" each "Jamaat" belongs to the prayer before it. Sunrise has none. */
function besideItsPrayer(words: string, columns: Column[]): Pick<Column, "prayer" | "says" | "alias"> | undefined {
  const says = meaningIn(words), before = columns.filter((c) => c.prayer !== "sunrise").at(-1);
  // Any other word, such as a prayer's name spelt wrong, means that it may belong elsewhere.
  const plain = words.replace(/(jam+a+) a/g, "$1a").split(" ").every((word) => meaningIn(word) || /^(?:times?|sala[ht]?|prayers?|at|the|mosque|masjid)$/.test(word));
  return says && plain && before ? { prayer: before.prayer, says, alias: false } : undefined;
}

/** Adds the group to a heading that needs it. "Notes" after the last group is not part of that group. */
function joinHeading(group: string, directlyAbove: boolean, own: string): string {
  const words = simple(own), over = simple(group), says = meaningIn(words);
  const needsGroup = prayerIn(words)
    ? !says && !prayerIn(over) && meaningIn(over)
    : directlyAbove || says || ASR_KIND.test(words) || SALAH.test(words);
  return needsGroup ? `${group} ${own}`.trim() : own;
}

/* ---------- what each column holds ---------- */

/** `title` is whatever stands above the headings. */
function decideMeaning(columns: Column[], name: string, title: string, asked: Meaning | undefined): { meaning: Meaning; sure: boolean } {
  if (asked) return { meaning: asked, sure: true };
  const plain = columns.filter((c) => !c.says && c.prayer !== "sunrise" && c.prayer !== "jumuah");
  const beside = (says: Meaning): boolean => plain.some((p) => columns.some((c) => c.prayer === p.prayer && c.says === says && !c.alias));
  // "Fajr" beside "Fajr Jamaat" can only be when Fajr begins, and the other way round.
  if (!plain.length || beside("jamaat")) return { meaning: "begins", sure: true };
  if (beside("begins")) return { meaning: "jamaat", sure: true };
  const says = (text: string): Meaning | undefined => {
    const words = simple(text), jamaat = SAYS_JAMAAT.test(words);
    return jamaat === SAYS_BEGINS.test(words) ? undefined : jamaat ? "jamaat" : "begins";
  };
  const named = says(name);
  if (named) return { meaning: named, sure: true };
  // "Prayer and jamaat times" may well stand over beginning times alone, so this has to be asked.
  if (says(title) === "jamaat") return { meaning: "jamaat", sure: false };
  // Jumu’ah is always a jamaat, so its heading says nothing about the others. Nor does a Sunrise column,
  // which many jamaat timetables have too.
  return { meaning: "begins", sure: columns.some((c) => c.says === "jamaat" && c.prayer !== "jumuah") };
}

function fieldOf({ prayer, says }: Column, meaning: Meaning): Field {
  if (prayer === "sunrise" || prayer === "jumuah") return prayer;
  return (says ?? meaning) === "jamaat" ? `${prayer}_jamaat` : prayer;
}

/** Of two columns for the same times the lower one is used. For Jumu’ah that is the jamaat, the time the site shows. */
function rank({ prayer, says, alias }: Column): number {
  if (prayer === "jumuah") return says === "jamaat" ? 0 : says ? 2 : 1;
  return alias ? 1 : 0;
}

interface Used {
  field: Field;
  column: Column;
}

function pickColumns(columns: Column[], meaning: Meaning, clash: (field: Field, kept: Column, left: Column) => void): Used[] {
  const byField = new Map<Field, Column[]>();
  for (const c of columns) {
    const field = fieldOf(c, meaning);
    byField.set(field, [...(byField.get(field) ?? []), c]);
  }
  return [...byField].map(([field, all]) => {
    const [kept, ...rest] = all.sort((a, b) => rank(a) - rank(b));
    for (const left of rest) clash(field, kept!, left);
    return { field, column: kept! };
  }).sort((a, b) => a.column.index - b.column.index);
}

/* ---------- times ---------- */

/** A time as it is written, before deciding whether 5:22 is morning or evening. */
interface Clock {
  h: number;
  m: number;
  half: "am" | "pm" | undefined;
}

const TIME = /^(\d{1,2})(?:[:.]?(\d{2})(?:[:.]\d{2})?)?\s*(?:([ap])\.?\s?m?\.?)?$/i;

/** Excel's times without a date fall on its first day, in 1899, or in 1904 in files from old Macs. */
const LAST_TIME_ONLY_YEAR = 1904;

/** Undefined for a blank cell, null for one that is not a time. */
function readClock(cell: Cell, dotted: boolean): Clock | null | undefined {
  if (isBlank(cell)) return undefined;
  if (cell instanceof Date) {
    const days = cell.getTime() / DAY_MS;
    // A date without a time is a slip: Excel turns "5-30" into 30 May.
    return cell.getUTCFullYear() > LAST_TIME_ONLY_YEAR && Number.isInteger(days) ? null : ofDay(days - Math.floor(days));
  }
  if (typeof cell === "number") return readNumber(cell, dotted);
  if (typeof cell !== "string") return null;
  const t = TIME.exec(cell.trim());
  if (!t || !(t[2] || t[3])) return readNumber(Number(cell), dotted);
  const h = Number(t[1]), m = Number(t[2] ?? 0);
  if (h > 23 || m > 59) return null;
  return { h, m, half: !t[3] || h > 12 ? undefined : t[3].toLowerCase() === "a" ? "am" : "pm" };
}

function ofDay(fraction: number): Clock | null {
  if (Number.isNaN(fraction)) return null;
  const minutes = Math.round(fraction * 1440) % 1440;
  return { h: Math.floor(minutes / 60), m: minutes % 60, half: undefined };
}

/** A number is a fraction of a day, or a time typed as 6.49 or 649. Excel shortens 7.30 to 7.3 and 8.00 to 8. */
function readNumber(n: number, dotted: boolean): Clock | null {
  if (n >= 0 && n < 1) return ofDay(n);
  // A lone 5 may well mean five minutes after the athan. Only among times such as 4.45 is it five o’clock.
  if (!(n >= 1) || (Number.isInteger(n) && n < 100 && !(dotted && n < 24))) return null;
  const digits = n < 24 ? n * 100 : n, hhmm = Math.round(digits);
  const h = Math.floor(hhmm / 100), m = hhmm % 100;
  return Math.abs(digits - hhmm) < 1e-6 && h < 24 && m < 60 ? { h, m, half: undefined } : null;
}

/** On a 12-hour clock with no am or pm, the hours that have to be after noon. */
const AFTERNOON: Record<Prayer, [from: number, to: number]> = {
  fajr: [0, 0], sunrise: [0, 0], dhuhr: [1, 5], jumuah: [1, 5], asr: [1, 11], maghrib: [1, 11], isha: [4, 11],
};
const isAfternoon = (prayer: Prayer, h: number): boolean => h > 0 && h >= AFTERNOON[prayer][0] && h <= AFTERNOON[prayer][1];

/** Reads the times of one column. Whether it is on a 12-hour or a 24-hour clock is settled by most of its cells, because the columns of one sheet can differ. */
function readColumn(prayer: Prayer, cells: Cell[]): (Minutes | null | undefined)[] {
  const dotted = cells.some((cell) => (typeof cell === "number" || typeof cell === "string") && Number(cell) > 1 && Number(cell) < 24 && !Number.isInteger(Number(cell)));
  const clocks = cells.map((cell) => readClock(cell, dotted));
  const unmarked = clocks.filter((t) => t != null && !t.half) as Clock[];
  const clock24 = unmarked.filter((t) => t.h > 12 || t.h === 0).length;
  const twelve = clock24 === 0 || clock24 < unmarked.filter((t) => isAfternoon(prayer, t.h)).length;
  return clocks.map((t) => t && toMinutes(prayer, t, twelve));
}

function toMinutes(prayer: Prayer, { h, m, half }: Clock, twelve: boolean): Minutes {
  if (half) h = (h % 12) + (half === "pm" ? 12 : 0);
  else if (twelve && isAfternoon(prayer, h)) h += 12;
  else if (twelve && h === 12 && (prayer === "fajr" || prayer === "sunrise" || prayer === "isha")) h = 0;
  // An Isha after midnight still belongs to the day before.
  return h * 60 + m + (prayer === "isha" && h < 4 ? 1440 : 0);
}

/* ---------- dates ---------- */

/** A date as it is written. While `open`, `day` and `month` may have to change places. */
interface Written {
  day: number;
  month: number;
  year: number | undefined;
  open: boolean;
}

interface ReadDate extends Written {
  order: DateOrder;
  /** yyyy-mm-dd, which may still not be a real date. Undefined when the year is not known. */
  iso: string | undefined;
}

const WEEKDAY = /\b(?:mon|tues?|wed(?:s|nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\b/g;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthNumber = (word: string): number => (word.length < 3 ? 0 : MONTHS.findIndex((m) => m.startsWith(word)) + 1);

/** Days from 30 December 1899, Excel's day 0, to 1970. */
const EXCEL_1970 = 25569;

function readDate(cell: Cell): Written | null {
  if (typeof cell === "string" && /^\d{5}$/.test(cell.trim())) cell = Number(cell);
  if (typeof cell === "number") cell = new Date((Math.floor(cell) - EXCEL_1970) * DAY_MS);
  if (cell instanceof Date) {
    const year = cell.getUTCFullYear();
    return year >= 2000 && year < 2100 ? { day: cell.getUTCDate(), month: cell.getUTCMonth() + 1, year, open: false } : null;
  }
  if (typeof cell !== "string") return null;
  const parts = cell.toLowerCase()
    .replace(/[\st]\d{1,2}:\d{2}.*$/, "")
    .replace(WEEKDAY, " ")
    .replace(/(\d)(?:st|nd|rd|th)\b/g, "$1")
    .split(/[\s,./()\-–]+/)
    .filter((part) => part && part !== "of");
  if (parts.length < 2 || parts.length > 3) return null;

  const named = parts.findIndex((part) => monthNumber(part) > 0);
  const yearFirst = parts[0]!.length === 4;
  const [a, b, c] = named === 0 ? [parts[1]!, parts[0]!, parts[2]] : yearFirst ? [parts[2], parts[1]!, parts[0]!] : [parts[0]!, parts[1]!, parts[2]];
  const day = small(a), month = named >= 0 ? monthNumber(b) : small(b), year = c === undefined ? undefined : readYear(c);
  if (!day || !month || year === null) return null;
  return { day, month, year, open: named < 0 && !yearFirst };
}

const small = (text: string | undefined): number => (text && /^\d{1,2}$/.test(text) && Number(text) <= 31 ? Number(text) : 0);
const readYear = (text: string): number | null => (/^\d{2}$/.test(text) ? 2000 + Number(text) : /^20\d{2}$/.test(text) ? Number(text) : null);

function readDates(cells: Cell[], name: string, options: SheetOptions, warn: (i: number, text: string) => void): (ReadDate | null)[] {
  const written = cells.map(readDate);
  const open = written.filter((w) => w?.open) as Written[];
  const order = options.dateOrder ?? (open.some((w) => w.month > 12) && !open.some((w) => w.day > 12) ? "mdy" : "dmy");
  if (order === "mdy") for (const w of open) [w.day, w.month] = [w.month, w.day];

  // An Excel set up for American dates turns 05/01/2027 into 1 May but leaves 13/01/2027 as text.
  const typed = cells.findIndex((cell, i) => typeof cell === "string" && written[i]?.open);
  if (open.length && order === "dmy" && open.every((w) => w.day > 12) && cells.some((cell) => cell instanceof Date)
    && cells.every((cell, i) => !(cell instanceof Date) || !written[i] || written[i].day <= 12)) {
    warn(typed, `Some dates here, such as “${show(cells[typed])}”, are text and the others are Excel dates. Excel may have swapped the day and the month in the others, so check that the right days have changed.`);
  }

  fillYears(written.filter((w) => w !== null), options.year, yearIn(name));
  return written.map((w) => w && { ...w, order, iso: w.year === undefined ? undefined : `${w.year}-${two(w.month)}-${two(w.day)}` });
}

/** Gives a year to the dates without one: that of the dates around them, moving on where December turns into January. */
function fillYears(dates: Written[], asked: number | undefined, named: number | undefined): void {
  const turns = (before: Written, after: Written): number => (before.month >= 11 && after.month <= 2 ? 1 : 0);
  const first = dates.find((d) => d.year === undefined);
  if (first) first.year = asked ?? (dates.some((d) => d.year !== undefined) ? undefined : named);
  for (let i = 1; i < dates.length; i++) {
    const before = dates[i - 1]!, d = dates[i]!;
    if (before.year !== undefined) d.year ??= before.year + turns(before, d);
  }
  for (let i = dates.length - 2; i >= 0; i--) {
    const d = dates[i]!, after = dates[i + 1]!;
    if (after.year !== undefined) d.year ??= after.year - turns(d, after);
  }
}

const two = (n: number): string => String(n).padStart(2, "0");
const yearIn = (name: string): number | undefined => {
  const found = /(?:^|\D)(20\d\d)(?!\d)/.exec(name);
  return found ? Number(found[1]) : undefined;
};

/* ---------- several sheets, and CSV ---------- */

/** Joins the sheets of one or more files by date. Where sheets disagree the later one wins, and the clash is listed. */
export function mergeSheets(readings: readonly SheetReading[]): Merged {
  const days = new Map<string, DayPatch>(), told = new Map<string, Conflict>();
  for (const { name: sheet, patches } of readings) {
    for (const patch of patches) {
      const { date } = patch, day = days.get(date) ?? { date };
      days.set(date, day);
      for (const field of FIELDS) {
        const minutes = patch[field];
        if (minutes === undefined) continue;
        day[field] = minutes;
        const key = `${date} ${field}`, before = told.get(key);
        if (before) before.says.push({ sheet, minutes });
        else told.set(key, { date, field, says: [{ sheet, minutes }] });
      }
    }
  }
  const byDate = (a: { date: string }, b: { date: string }): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return {
    patches: [...days.values()].sort(byDate),
    conflicts: [...told.values()].filter(({ says }) => says.some((s) => s.minutes !== says[0]!.minutes)).sort(byDate),
  };
}

/** Splits CSV text into cells. Handles quotes, a byte order mark, and commas, semicolons or tabs. */
export function readCsv(text: string): string[][] {
  if (text.startsWith("\uFEFF")) text = text.slice(1);
  const start = text.slice(0, 5000).replace(/"[^"]*"/g, "");
  const [delimiter] = [",", ";", "\t"].map((d) => [d, start.split(d).length] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i]!;
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}
