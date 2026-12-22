/** What was read from the chosen files, what still has to be asked, and what it all comes to. */

import { plan, type Plan } from "../../shared/check.ts";
import { mergeSheets, readSheet, type Conflict, type SheetInput, type SheetOptions, type SheetReading } from "../../shared/sheet.ts";
import { FIELDS, addDays, isRealDate, type DayPatch, type DayRow, type Minutes } from "../../shared/times.ts";

/** The most days the server takes at once. */
export const MOST_DAYS = 1500;

export interface OpenSheet {
  file: string;
  input: SheetInput;
  use: boolean;
  options: SheetOptions;
  reading: SheetReading;
  /** Things only the person can say. Each stays on the page once answered, so that the answer can be changed. */
  asks: { meaning: boolean; year: boolean; order: { written: string; dmy: string; mdy: string } | null };
  /** For dates without a year: the one in the file's name, if it has one. It may only be the year the file was made. */
  likelyYear: number | undefined;
}

export function openSheet(file: string, input: SheetInput): OpenSheet {
  const reading = readSheet(input), first = reading.patches[0]?.date;
  const [one, another] = [2026, 2027].map((year) => readSheet(input, { year }).patches);
  const yearless = one!.length > 0 && one!.every((p, i) => p.date !== another![i]?.date);
  return {
    file, input, use: reading.readable, options: {}, reading,
    likelyYear: yearless && first ? Number(first.slice(0, 4)) : undefined,
    asks: {
      meaning: reading.readable && !reading.sure,
      year: yearless,
      order: eitherWay(input, reading),
    },
  };
}

export function answer(sheet: OpenSheet, options: SheetOptions): void {
  sheet.options = { ...sheet.options, ...options };
  sheet.reading = readSheet(sheet.input, sheet.options);
}

export const unanswered = (s: OpenSheet): boolean =>
  s.use && ((s.asks.meaning && !s.options.meaning) || (s.asks.year && !s.options.year && !s.likelyYear) || (s.asks.order !== null && !s.options.dateOrder));

/** Dates such as 05/06/2027 make sense with the day first and with the month first. Days in a row settle it. */
function eitherWay(input: SheetInput, dayFirst: SheetReading): OpenSheet["asks"]["order"] {
  const monthFirst = readSheet(input, { dateOrder: "mdy" });
  const asRead = readSheet(input, { dateOrder: "dmy" });
  const a = asRead.patches.map((p) => p.date), b = monthFirst.patches.map((p) => p.date);
  const errors = (r: SheetReading): number => r.problems.filter((p) => p.level === "error").length;
  if (!dayFirst.readable || !a.length || a.length !== b.length || errors(asRead) !== errors(monthFirst)) return null;
  const i = a.findIndex((date, n) => date !== b[n]);
  if (i < 0 || (isRun(a) && !isRun(b))) return null;
  const [year, month, day] = a[i]!.split("-");
  return { written: `${day}/${month}/${year}`, dmy: a[i]!, mdy: b[i]! };
}

const isRun = (dates: string[]): boolean => dates.length > 1 && dates.every((d, i) => i === 0 || (isRealDate(d) && addDays(dates[i - 1]!, 1) === d));

export interface Settled extends Conflict {
  /** The time that will be saved. */
  used: Minutes;
}

/** Sheets that disagree with nothing to show which of them is right, so the person has to say. */
export interface Clash {
  /** The names of the sheets, which is also what an answer goes by. */
  key: string;
  conflicts: Conflict[];
  /** The sheets to choose from. Those that agree with each other every time are one choice. */
  choices: string[][];
  /** The sheet that was chosen, if one has been. */
  right: string | undefined;
}

export interface Outcome {
  patches: DayPatch[];
  conflicts: Settled[];
  clashes: Clash[];
  plan: Plan;
}

/**
 * Lays the sheets in use over the saved days.
 * The same times are often on two or three sheets of a file, and a correction made on only one of them.
 * So where one sheet alone differs from the saved time, that is the correction, and it is used.
 * Otherwise the sheet named in `right` is used, by the key of the clash.
 */
export function outcome(sheets: readonly OpenSheet[], saved: ReadonlyMap<string, DayRow>, right: ReadonlyMap<string, string>): Outcome {
  const used = sheets.filter((s) => s.use && s.reading.readable), files = new Set(used.map((s) => s.file));
  const { patches, conflicts } = mergeSheets(used.map((s) => ({ ...s.reading, name: files.size > 1 && s.reading.name !== s.file ? `${s.reading.name} in ${s.file}` : s.reading.name })));
  const byDate = new Map(patches.map((p) => [p.date, p]));
  const settled: Settled[] = [], open = new Map<string, Conflict[]>();
  for (const c of conflicts) {
    const now = saved.get(c.date)?.[c.field], news = c.says.filter((s) => s.minutes !== now);
    if (now != null && news.length === 1) {
      const used = byDate.get(c.date)![c.field] = news[0]!.minutes;
      settled.push({ ...c, used });
    } else {
      const key = c.says.map((s) => s.sheet).join("\n");
      open.set(key, [...(open.get(key) ?? []), c]);
    }
  }
  const clashes = [...open].map(([key, some]): Clash => {
    const alike = new Map<string, string[]>();
    some[0]!.says.forEach(({ sheet }, i) => {
      const times = some.map((c) => c.says[i]!.minutes).join();
      alike.set(times, [...(alike.get(times) ?? []), sheet]);
    });
    const chosen = right.get(key);
    if (chosen) for (const c of some) byDate.get(c.date)![c.field] = c.says.find((s) => s.sheet === chosen)!.minutes;
    return { key, conflicts: some, choices: [...alike.values()], right: chosen };
  });
  return { patches, conflicts: settled, clashes, plan: plan(saved, patches) };
}

/** What to send: only the times that the review shows as new, so that nothing else changed since is put back. */
export function toSend({ plan: { rows } }: Outcome, saved: ReadonlyMap<string, DayRow>): DayPatch[] {
  return rows.map((row) => {
    const old = saved.get(row.date), patch: DayPatch = { date: row.date };
    for (const f of FIELDS) if (row[f] != null && row[f] !== old?.[f]) patch[f] = row[f];
    return patch;
  });
}
