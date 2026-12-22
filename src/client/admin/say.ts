/** How the page words numbers, days and moments. */

import { DAY_MS, addDays, formatDay, time12, toMs, ukClock } from "../../shared/times.ts";

export const today = (): string => new Date(ukClock(Date.now()).day).toISOString().slice(0, 10);

export const count = (n: number, one: string, many = one + "s"): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export function list(items: readonly string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** "3 days added and 1 day changed", or nothing. */
export const tally = ({ added, changed }: { added: number; changed: number }): string =>
  list([added ? `${count(added, "day")} added` : "", changed ? `${count(changed, "day")} changed` : ""].filter(Boolean));

/** What is said after times were saved. The numbers are missing when the answer got lost. */
export const savedDays = (done: { added: number; changed: number } | undefined): string =>
  done ? `Saved. ${tally(done) || "Nothing was different"}.` : "Saved.";

/** 5 March 2027 */
export const dateOf = (date: string): string => formatDay(toMs(date), { day: "numeric", month: "long", year: "numeric" });
/** Friday 5 March */
export const dayOf = (date: string): string => formatDay(toMs(date), { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
/** Fri 5 Mar */
export const shortDayOf = (date: string): string => formatDay(toMs(date), { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
/** Fri 5 Mar 2027 */
export const shortDateOf = (date: string): string => `${shortDayOf(date)} ${date.slice(0, 4)}`;
export const monthOf = (month: string): string => formatDay(toMs(month + "-01"), { month: "long", year: "numeric" });

/** "3 to 14 June 2027", "28 May to 3 June 2027" or "3 June 2027". */
export function span(from: string, to: string): string {
  if (from === to) return dateOf(from);
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${dateOf(from)} to ${dateOf(to)}`;
  const start = from.slice(0, 7) === to.slice(0, 7) ? String(Number(from.slice(8))) : formatDay(toMs(from), { day: "numeric", month: "long" });
  return `${start} to ${dateOf(to)}`;
}

export function runs(dates: readonly string[]): [string, string][] {
  const out: [string, string][] = [];
  for (const date of [...new Set(dates)].sort()) {
    const last = out.at(-1);
    if (last && addDays(last[1], 1) === date) last[1] = date;
    else out.push([date, date]);
  }
  return out;
}

/** Which days, in as few words as will do. */
export function days(dates: readonly string[]): string {
  const all = runs(dates);
  if (!all.length) return "";
  if (all.length <= 3) return list(all.map(([a, b]) => span(a, b)));
  return `between ${span(all[0]![0], all.at(-1)![1]).replace(" to ", " and ")}`;
}

/** "(12 days, 3 to 14 June 2027)", to put after what is wrong with them. */
export const where = (dates: readonly string[]): string => `(${dates.length > 1 ? `${count(dates.length, "day")}, ` : ""}${days(dates)})`;

/** "today at 4:52 pm" */
export function moment(iso: string): string {
  const then = ukClock(Date.parse(iso)), ago = Math.round((ukClock(Date.now()).day - then.day) / DAY_MS);
  const day = ago === 0 ? "today" : ago === 1 ? "yesterday" : `on ${formatDay(then.day, { day: "numeric", month: "long", ...(ago > 300 ? { year: "numeric" } : {}) })}`;
  return `${day} at ${time12(then.minutes, true).replace(" ", "\u00a0")}`;
}
