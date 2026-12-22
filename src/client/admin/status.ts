/** The one line that answers "is everything all right?" */

import { DAY_MS, addDays, toMs } from "../../shared/times.ts";
import { count, dateOf, days, today } from "./say.ts";
import { store } from "./store.ts";

/** With fewer days left than this, it is time to add the next timetable. */
const SOON = 45;

export interface Status {
  title: string;
  detail: string;
  /** What to do about it, when something needs doing: bring in a file, or look at the first day that is missing. */
  todo: { words: string; day: string | null } | null;
}

export function status(): Status {
  const dates = [...store.days.keys()].sort(), now = today(), last = dates.at(-1);
  const bringIn = (words: string): Status["todo"] => ({ words, day: null });
  if (!last) return { title: "There are no prayer times yet", detail: "Import a timetable, or type the times in by hand.", todo: bringIn("Import a timetable") };
  if (last < now) return { title: `The prayer times ran out on ${dateOf(last)}`, detail: "The website and the TV have nothing to show for today.", todo: bringIn("Import the next timetable") };

  const daysTo = (date: string): number => Math.round((toMs(date) - toMs(now)) / DAY_MS);
  const gaps: string[] = [];
  for (let d = now; d < last; d = addDays(d, 1)) if (!store.days.has(d)) gaps.push(d);
  if (gaps.length && daysTo(gaps[0]!) < SOON) {
    return {
      title: gaps[0] === now ? "There are no prayer times for today" : `${count(gaps.length, "day has", "days have")} no prayer times`,
      detail: `Missing: ${days(gaps)}.`,
      todo: { words: "Go to the first one", day: gaps[0]! },
    };
  }
  const until = gaps.length ? addDays(gaps[0]!, -1) : last, left = daysTo(until);
  if (left < SOON) {
    const when = left === 0 ? "today" : left === 1 ? "tomorrow" : `on ${dateOf(until)}`;
    return { title: `The prayer times run out ${when}`, detail: `${left > 1 ? `That is ${count(left, "day")} away. ` : ""}Import the next timetable to keep the website and the TV going.`, todo: bringIn("Import the next timetable") };
  }
  const title = `Times are in place until ${dateOf(until)}`;
  return gaps.length
    ? { title, detail: `After that, ${count(gaps.length, "day has", "days have")} no times: ${days(gaps)}.`, todo: { words: "Go to the first one", day: gaps[0]! } }
    : { title, detail: `Every day from today is there, ${count(left + 1, "day")} in all.`, todo: null };
}
