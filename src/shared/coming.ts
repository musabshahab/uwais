/** What is worth telling people about the week ahead. All of it comes from the timetable. */

import { COLUMNS, movedAlong, type Timetable } from "./day.ts";
import { DAY_MS, longDate, time12 } from "./times.ts";

export interface Change {
  ms: number;
  name: string;
  from: number;
  to: number;
}

/** Jamaat times that change in the next seven days. What moves daily with the sun is left out: Maghrib, and in Ramadan Fajr. */
export function comingChanges(table: Timetable, today: number): Change[] {
  const out: Change[] = [];
  for (let n = 1; n <= 7; n++) {
    const day = table.day(today + n * DAY_MS), before = table.day(today + (n - 1) * DAY_MS);
    if (!day.known || !before.known) continue;
    for (const i of COLUMNS) {
      const from = before.plain[i], to = day.plain[i];
      if (i === 4 || from == null || to == null || from === to || movedAlong(day.begins[i]! - before.begins[i]!, to - from)) continue;
      out.push({ ms: day.ms, name: ["Fajr", "", "Dhuhr", "Asr", "", "Isha"][i]!, from, to });
    }
  }
  return out;
}

/** "From Friday 8 January: Fajr Jama’ah 6:45 am, Asr Jama’ah 2:45 pm", one line per day that has changes. */
export function changeLines(changes: Change[]): string[] {
  const days = new Map<number, string[]>();
  for (const c of changes) days.set(c.ms, [...(days.get(c.ms) ?? []), `${c.name} Jama’ah ${time12(c.to, true)}`]);
  return [...days].map(([ms, parts]) => `From ${longDate(ms)}: ${parts.join(", ")}`);
}
