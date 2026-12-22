/** Working out what an import or a hand edit would change, and whether the result makes sense. */

import { BEGINS, DAY_MS, FIELDS, LABEL, isFriday, isRealDate, toDate, toMs, ukOffset, type Begin, type DayPatch, type DayRow, type Field } from "./times.ts";

export interface Problem {
  /** An error stops the save. A warning is shown, and the person decides. */
  level: "error" | "warning";
  date: string;
  field: Field;
  /** Says what is wrong without naming the date, so the same problem on many days can be grouped. */
  text: string;
}

export interface Plan {
  /** Every day that would be written, whole, in date order. */
  rows: DayRow[];
  added: string[];
  changed: string[];
  /** Days named in the patches that already hold exactly these times. */
  same: string[];
  problems: Problem[];
}

/** Lays patches over the days that exist. Nothing is saved here. */
export function plan(existing: ReadonlyMap<string, DayRow>, patches: readonly DayPatch[]): Plan {
  const next = new Map<string, DayRow>();
  const missing: Problem[] = [];
  const added: string[] = [], changed: string[] = [], same: string[] = [];

  for (const patch of patches) {
    const base = next.get(patch.date) ?? existing.get(patch.date);
    const row = { date: patch.date } as DayRow;
    for (const f of FIELDS) row[f] = (patch[f] ?? base?.[f] ?? null) as number;
    next.set(patch.date, row);
  }
  for (const [date, row] of next) {
    const old = existing.get(date);
    const gaps = BEGINS.filter((f) => row[f] == null);
    if (gaps.length) {
      next.delete(date);
      for (const field of gaps) missing.push({ level: "error", date, field, text: `${LABEL[field]} has no beginning time` });
    } else if (!old) added.push(date);
    else if (FIELDS.some((f) => old[f] !== row[f])) changed.push(date);
    else {
      same.push(date);
      next.delete(date);
    }
  }

  const rows = [...next.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  return { rows, added: added.sort(), changed: changed.sort(), same: same.sort(), problems: [...missing, ...rows.flatMap((r) => checkDay(r, existing, next))] };
}

/** Largest step a beginning time takes from one day to the next, clock changes aside. */
const STEP = 15;

/** Longest wait from the beginning of Isha to its jamaat. In winter it is a fixed time, about two and a half hours on. */
const ISHA_WAIT = 180;

const WINDOWS: [Field, Begin, Begin | null][] = [
  ["fajr_jamaat", "fajr", "sunrise"],
  ["dhuhr_jamaat", "dhuhr", "asr"],
  ["asr_jamaat", "asr", "maghrib"],
  ["maghrib_jamaat", "maghrib", "isha"],
  ["isha_jamaat", "isha", null],
  ["jumuah", "dhuhr", "asr"],
];

/** Checks one day of a plan, among the days saved already and the others in the plan. */
function checkDay(row: DayRow, existing: ReadonlyMap<string, DayRow>, planned: ReadonlyMap<string, DayRow>): Problem[] {
  const out: Problem[] = [];
  const say = (level: Problem["level"], field: Field, text: string): void => void out.push({ level, date: row.date, field, text });
  const ms = toMs(row.date), fridayPrayer = isFriday(ms) && row.jumuah != null;

  if (!isRealDate(row.date)) {
    say("error", "fajr", "This is not a real date");
    return out;
  }
  for (const f of FIELDS) {
    const v = row[f];
    if (v != null && (!Number.isInteger(v) || v < 0 || v >= 1440 + 240)) say("error", f, `${LABEL[f]} is not a time of day`);
  }
  for (let i = 1; i < BEGINS.length; i++) {
    const a = BEGINS[i - 1]!, b = BEGINS[i]!;
    if (row[b] <= row[a]) say("error", b, `${LABEL[b]} is not after ${LABEL[a]}`);
  }
  if (out.length) return out;

  for (const [field, from, to] of WINDOWS) {
    const v = row[field];
    // On a Friday the Dhuhr jamaat is not shown, so it is not checked either.
    if (field === "dhuhr_jamaat" && fridayPrayer) continue;
    if (v == null) {
      // A day that is saved already keeps the time it has. A new one has nothing to keep. Jumu’ah has its own rule below.
      if (field !== "jumuah" && !existing.has(row.date)) say("warning", field, `${LABEL[field]} has no time`);
      continue;
    }
    if (v < row[from]) say("warning", field, `${LABEL[field]} is before ${LABEL[from]} begins`);
    else if (to && v >= row[to]) say("warning", field, `${LABEL[field]} is not before ${to === "sunrise" ? "sunrise" : LABEL[to] + " begins"}`);
  }
  if (row.isha_jamaat != null && row.isha_jamaat > row.isha + ISHA_WAIT) say("warning", "isha_jamaat", "Isha Jama’ah is more than 3 hours after Isha begins");
  if (isFriday(ms) && row.jumuah == null) say("warning", "jumuah", "This Friday has no Jumu’ah time");
  if (!isFriday(ms) && row.jumuah != null) say("warning", "jumuah", "There is a Jumu’ah time on a day that isn’t Friday. It won’t be shown");

  // Against the sun a day only ever moves by a few minutes, so a jump is a slip or a missed clock change.
  const dayBefore = toDate(ms - DAY_MS), dayAfter = toDate(ms + DAY_MS);
  const before = planned.get(dayBefore) ?? existing.get(dayBefore);
  const offset = (day: number): number => ukOffset(day + DAY_MS / 2);
  for (const f of BEGINS) {
    const time = row[f] - offset(ms);
    const jumps = (other: DayRow | undefined, day: number): boolean => other != null && Math.abs(time - (other[f] - offset(day))) > STEP;
    if (jumps(before, ms - DAY_MS)) {
      say("warning", f, offset(ms) !== offset(ms - DAY_MS)
        ? `${LABEL[f]} doesn’t move by an hour on the day the clocks change`
        : `${LABEL[f]} jumps by more than ${STEP} minutes from the day before`);
    } else if (!planned.has(dayAfter) && jumps(existing.get(dayAfter), ms + DAY_MS)) {
      // When the day after is changed too, it speaks for itself.
      say("warning", f, `${LABEL[f]} jumps by more than ${STEP} minutes to the day after`);
    }
  }
  return out;
}
