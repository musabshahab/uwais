/** The sentences that say what is next. The server and the page write the same ones. */

import { hijri } from "./hijri.ts";
import type { Day, Next, Timetable } from "./day.ts";
import { DAY_MS, formatDay, instant, longDate, time12, type Minutes } from "./times.ts";

/** A wait split into figures and units: [["1", "h"], ["20", "min"], ["05", "s"]]. */
export type Wait = [string, string][];

/** Always with seconds. */
export function wait(minutes: number): Wait {
  const total = Math.max(0, Math.ceil(minutes * 60 - 1e-3));
  const h = Math.floor(total / 3600), min = Math.floor(total / 60) % 60, s = total % 60;
  const out: Wait = [];
  if (h) out.push([String(h), "h"]);
  if (min || h) out.push([String(min), "min"]);
  out.push([out.length ? String(s).padStart(2, "0") : String(s), "s"]);
  return out;
}

export interface Headline {
  /** "Asr Jama’ah" */
  what: string;
  /** How long is left, or plain words such as "is now", or empty. */
  until: Wait | string;
  /** "Begins 1:27 pm, Jama’ah 2:30 pm" */
  detail: string;
}

/** The second line of the headline: "in 1 h 20 min 05 s", or "is now". */
export const untilHtml = (h: Headline): string =>
  typeof h.until === "string" ? h.until : "in " + h.until.map(([n, unit]) => `${n}<small>${unit}</small>`).join(" ");

/**
 * `now` is the moment itself, because the clock time alone can't tell the two hours apart that both read
 * 1:00 to 2:00 on the night the clocks go back.
 */
export function headline(table: Timetable, next: Next | null, ms: number, minutes: Minutes, now: number): Headline {
  if (!next) {
    const date = (of: number): string => formatDay(of, { day: "numeric", month: "long", year: "numeric" });
    return {
      what: "Prayer times",
      until: "",
      detail: table.empty ? "The timetable hasn’t been added yet."
        : ms === table.last ? `The timetable ends on ${date(ms)}.`
        : `There are no times for ${date(table.day(ms).known ? ms + DAY_MS : ms)} yet.`,
    };
  }
  const { day, i, kind, at, jumuah } = next;
  const left = (instant(day.ms, at) - now) / 6e4;
  const begins = day.begins[i]!, jamaat = day.jamaat[i] ?? null;
  const began = (ms - day.ms) / 6e4 + minutes >= begins;
  const tomorrow = next.ahead === 1 ? " tomorrow" : "";
  const start = `${jumuah ? "Dhuhr " : ""}${began ? "began" : "begins"} ${time12(begins, true)}${tomorrow}`;
  const together = jamaat == null ? "" : `, ${jumuah ? "Jumu’ah" : "Jama’ah"} ${time12(jamaat, true)}`;
  return {
    what: next.name + (jumuah ? "" : kind === "athan" ? " Athan" : " Jama’ah"),
    until: kind === "now" ? "is now" : wait(left),
    detail: (jumuah ? start : start[0]!.toUpperCase() + start.slice(1)) + together,
  };
}

/** For any day but today there is nothing to count down to, so the date itself is the headline. */
export function anotherDay(table: Timetable, ms: number): Headline {
  const day = table.day(ms);
  return {
    what: formatDay(ms, { weekday: "long" }),
    until: formatDay(ms, { day: "numeric", month: "long" }),
    detail: day.known ? `Daylight from ${time12(day.at[1]!, true)} to ${time12(day.at[4]!, true)}` : "There are no times for this day yet.",
  };
}

export function hijriText(ms: number, shift: number): string {
  const h = hijri(ms, shift);
  return `${h.day} ${h.month} ${h.year}`;
}

/** The coming Friday, or null when there is no Jumu’ah time for it. */
export function comingJumuah(table: Timetable, ms: number): { day: Day; time: Minutes; date: string } | null {
  const day = table.friday(ms);
  if (!day.known || day.names[2] !== "Jumu’ah") return null;
  return { day, time: day.jamaat[2]!, date: (day.ms === ms ? "Today, " : "") + longDate(day.ms) };
}

/** The time for the TV's column of Jumu’ah. Null on a Friday, when Jumu’ah stands in the place of Dhuhr. */
export function jumuahAhead(table: Timetable, ms: number): Minutes | null {
  const friday = comingJumuah(table, ms);
  return friday && friday.day.ms !== ms ? friday.time : null;
}
