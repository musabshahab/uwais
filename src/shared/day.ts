/** One day as the pages show it, and what comes next at any moment of it. */

import { DAY_MS, isFriday, unpack, toDate, toMs, ukOffset, type DayRow, type Minutes } from "./times.ts";
import type { Payload } from "./site.ts";
import { sunTimes } from "./sun.ts";

/** Fajr, Sunrise, Dhuhr or Jumu’ah, Asr, Maghrib, Isha. */
export const COLUMNS = [0, 1, 2, 3, 4, 5] as const;
const PRAYERS = [0, 2, 3, 4, 5] as const;
const MAGHRIB = 4;

export interface Day {
  ms: number;
  /** False when the timetable has nothing for this day. Then only `at` can be used. */
  known: boolean;
  friday: boolean;
  names: string[];
  begins: (Minutes | null)[];
  jamaat: (Minutes | null)[];
  /** The jamaat times with Dhuhr's left in place on a Friday. */
  plain: (Minutes | null)[];
  /** Where the six times fall for drawing the sun: the timetable's, or a rough guess for an unknown day. */
  at: Minutes[];
}

export class Timetable {
  private rows = new Map<string, DayRow>();
  private cache = new Map<number, Day>();
  readonly first: number;
  readonly last: number;

  constructor(payload: Pick<Payload, "days">) {
    for (const t of payload.days) this.rows.set(t[0], unpack(t));
    const dates = payload.days.map((t) => toMs(t[0]));
    this.first = dates.length ? Math.min(...dates) : NaN;
    this.last = dates.length ? Math.max(...dates) : NaN;
  }

  /**
   * The last day that visitors can turn to: the end of this year, or in December of the next one. A page has next
   * year's times long before that, so a TV or a phone without a connection goes on into January.
   */
  end(today: number): number {
    const date = new Date(today), december = date.getUTCMonth() === 11;
    return Math.min(this.last, Date.UTC(date.getUTCFullYear() + (december ? 1 : 0), 11, 31));
  }

  get empty(): boolean {
    return this.rows.size === 0;
  }

  day(ms: number): Day {
    let day = this.cache.get(ms);
    if (!day) this.cache.set(ms, (day = makeDay(ms, this.rows.get(toDate(ms)))));
    return day;
  }

  /** The first Friday on or after a day. */
  friday(ms: number): Day {
    while (!isFriday(ms)) ms += DAY_MS;
    return this.day(ms);
  }
}

function makeDay(ms: number, row: DayRow | undefined): Day {
  const friday = isFriday(ms);
  const jumuah = friday && row ? row.jumuah : null;
  const names = ["Fajr", "Sunrise", jumuah != null ? "Jumu’ah" : "Dhuhr", "Asr", "Maghrib", "Isha"];
  if (!row) {
    const none = [null, null, null, null, null, null];
    return { ms, known: false, friday, names, begins: none, jamaat: none, plain: none, at: sunTimes(ms, ukOffset(ms + DAY_MS / 2)) };
  }
  const begins = [row.fajr, row.sunrise, row.dhuhr, row.asr, row.maghrib, row.isha];
  const plain = [row.fajr_jamaat, null, row.dhuhr_jamaat, row.asr_jamaat, row.maghrib_jamaat, row.isha_jamaat];
  return { ms, known: true, friday, names, begins, at: begins, plain, jamaat: plain.map((t, i) => (i === 2 ? (jumuah ?? t) : t)) };
}

/** How far to look for another day with the same prayer: over a Friday that has none, but not over a season. */
const LOOK = 14;

/** The times as they are shown, with Jumu’ah in place of Dhuhr on a Friday, or without Jumu’ah. */
export type Times = "jamaat" | "plain";

/** The days before or after one on which the same prayer has a Jama’ah, the nearest first. */
function* beside(table: Timetable, day: Day, i: number, by: 1 | -1, times: Times): Generator<Day> {
  for (let n = 1; n <= LOOK; n++) {
    const other = table.day(day.ms + by * n * DAY_MS);
    if (other[times][i] != null && (times === "plain" || other.names[i] === day.names[i])) yield other;
  }
}

/** The day on which the same prayer was last held, so the last Friday for Jumu’ah. Undefined when it is too long ago. */
export const lastHeld = (table: Timetable, day: Day, i: number): Day | undefined => beside(table, day, i, -1, "jamaat").next().value ?? undefined;

/** The nearest time before or after a day that the prayer began at another minute or had another Jama’ah, and by how much. */
function nearestMove(table: Timetable, day: Day, i: number, by: 1 | -1, times: Times): { begins: Minutes; jamaat: Minutes } | null {
  for (const other of beside(table, day, i, by, times)) {
    const begins = other.begins[i]! - day.begins[i]!, jamaat = other[times][i]! - day[times][i]!;
    if (begins || jamaat) return { begins, jamaat };
  }
  return null;
}

/**
 * Whether a Jama’ah has only moved along with the beginning of its prayer from one day to another, by as many minutes, and
 * so has no new time to announce. Fajr’s does that every day of Ramadan. It has to do so before and after as well: people
 * think that a time stays until they are told otherwise, and one that stays from now on is worth telling too. When the
 * clocks change, both can move by an hour, and that is a new time all the same.
 */
export function movedAlong(table: Timetable, from: Day, to: Day, i: number, times: Times): boolean {
  const begins = to.begins[i]! - from.begins[i]!;
  return to[times][i]! - from[times][i]! === begins && Math.abs(begins) < 45
    && nearestMove(table, from, i, -1, times)?.jamaat !== 0 && nearestMove(table, to, i, 1, times)?.jamaat !== 0;
}

/** Whether a Jama’ah goes on moving with the beginning of its prayer after this day, instead of keeping its time. */
export function movesOn(table: Timetable, day: Day, i: number, times: Times): boolean {
  const next = nearestMove(table, day, i, 1, times);
  return next != null && next.jamaat === next.begins;
}

export interface Next {
  /** Which column. */
  i: number;
  name: string;
  /** Counting down to the athan, counting down to the jamaat, or the jamaat has just started. */
  kind: "athan" | "jamaat" | "now";
  /** Whether it is Jumu’ah, which is not called a jamaat. */
  jumuah: boolean;
  /** When, in minutes after midnight of `day`. */
  at: Minutes;
  day: Day;
  /** Whole days from the day asked about: 0 today, 1 tomorrow, -1 for last night's Isha after midnight. */
  ahead: number;
}

/**
 * What comes next at a moment of a day. Null when the timetable runs out.
 * For `quiet` minutes from its start, a jamaat is what is happening now.
 */
export function whatsNext(table: Timetable, ms: number, minutes: Minutes, quiet: number): Next | null {
  // An Isha after midnight belongs to the day before.
  const late = table.day(ms - DAY_MS);
  if (late.known) {
    const found = inDay(late, minutes + 1440, quiet, -1);
    if (found) return found;
  }
  const today = table.day(ms);
  if (today.known) {
    const found = inDay(today, minutes, quiet, 0);
    if (found) return found;
  }
  const tomorrow = table.day(ms + DAY_MS);
  return tomorrow.known ? inDay(tomorrow, minutes - 1440, quiet, 1) : null;
}

function inDay(day: Day, m: Minutes, quiet: number, ahead: number): Next | null {
  for (const i of PRAYERS) {
    const begins = day.begins[i]!, jamaat = day.jamaat[i] ?? null;
    const jumuah = day.names[i] === "Jumu’ah";
    const base = { i, name: day.names[i]!, jumuah, day, ahead };
    // The mosque counts down to the jamaat. Only Maghrib is counted down to its athan first.
    if (m < begins && (i === MAGHRIB || jamaat == null)) return { ...base, kind: "athan", at: begins };
    if (jamaat == null) continue;
    if (m < jamaat) return { ...base, kind: "jamaat", at: jamaat };
    if (m < jamaat + quiet) return { ...base, kind: "now", at: jamaat };
  }
  return null;
}
