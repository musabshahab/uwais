/** What is worth telling people about the week ahead. All of it comes from the timetable. */

import { COLUMNS, movedAlong, movesOn, type Timetable } from "./day.ts";
import { DAY_MS, longDate, time12 } from "./times.ts";

export interface Change {
  ms: number;
  name: string;
  from: number;
  to: number;
  /** Whether it goes on moving with the sun from there, so that `to` holds for that day only. */
  movesOn: boolean;
}

/**
 * Said of a time that goes on moving. Not "earlier", because in some years Fajr gets later during Ramadan, and without a
 * comma, because the TV cuts long lines there.
 */
export const MOVES_ON = "and then changing daily";

/** Jamaat times that change in the next seven days. What moves daily with the sun is left out: Maghrib, and in Ramadan Fajr. */
export function comingChanges(table: Timetable, today: number): Change[] {
  const out: Change[] = [];
  for (let n = 1; n <= 7; n++) {
    const day = table.day(today + n * DAY_MS), before = table.day(today + (n - 1) * DAY_MS);
    if (!day.known || !before.known) continue;
    for (const i of COLUMNS) {
      const from = before.plain[i], to = day.plain[i];
      if (i === 4 || from == null || to == null || from === to || movedAlong(table, before, day, i, "plain")) continue;
      out.push({ ms: day.ms, name: ["Fajr", "", "Dhuhr", "Asr", "", "Isha"][i]!, from, to, movesOn: movesOn(table, day, i, "plain") });
    }
  }
  return out;
}

/** "From Friday 8 January: Fajr Jama’ah 6:45 am, Asr Jama’ah 2:45 pm", one line per day that has changes. */
export function changeLines(changes: Change[]): string[] {
  const days = new Map<number, string[]>();
  for (const c of changes) days.set(c.ms, [...(days.get(c.ms) ?? []), `${c.name} Jama’ah ${time12(c.to, true)}${c.movesOn ? ` ${MOVES_ON}` : ""}`]);
  return [...days].map(([ms, parts]) => `From ${longDate(ms)}: ${parts.join(", ")}`);
}
