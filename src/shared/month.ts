/** One month of the timetable: a straight lane for every prayer's Jama’ah, on which gold marks each new time. */

import { COLUMNS, lastHeld, movedAlong, type Day, type Timetable } from "./day.ts";
import { hijri } from "./hijri.ts";
import { DAY_MS, formatDay, time12, toDate, toMs, type Minutes } from "./times.ts";

/** A month is its first day. */
export const monthOf = (ms: number): number => toMs(toDate(ms).slice(0, 7) + "-01");
export const monthKey = (ms: number): string => toDate(ms).slice(0, 7);
export const addMonths = (ms: number, n: number): number => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
};

/** The month asked for, kept inside what visitors can turn to, or this month when nothing usable was asked. */
export function pickMonth(table: Timetable, asked: string | null, today: number): number {
  const want = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? toMs(asked + "-01") : monthOf(today);
  if (table.empty) return monthOf(today);
  return Math.min(monthOf(table.end(today)), Math.max(monthOf(table.first), want));
}

/** Where a month is found. This month has the page's plain address, which moves on to the next one by itself. */
export const monthPath = (month: number, today: number): string =>
  month === monthOf(today) ? "/timetable" : `/timetable?month=${monthKey(month)}`;

/** The page is light while the sun is up and dark while it is down, like the land on the home page. */
export const monthLook = (day: Day, m: Minutes): "day" | "night" => (m >= day.at[1]! && m < day.at[4]! ? "day" : "night");

export function daysIn(table: Timetable, month: number): Day[] {
  const out = [];
  for (let ms = month; ms < addMonths(month, 1); ms += DAY_MS) {
    const day = table.day(ms);
    if (day.known) out.push(day);
  }
  return out;
}

export function monthHead(table: Timetable, month: number, shift: number): { title: string; note: string } {
  const days = daysIn(table, month), a = hijri(days[0]?.ms ?? month, shift), z = hijri(days[days.length - 1]?.ms ?? addMonths(month, 1) - DAY_MS, shift);
  const from = a.year === z.year ? a.month : `${a.month} ${a.year}`;
  return { title: formatDay(month, { month: "long", year: "numeric" }), note: `${a.month === z.month ? "" : `${from} and `}${z.month} ${z.year}` };
}

/** Every month that visitors can turn to, as links, so that they work before the page's script does. */
export function monthLinks(table: Timetable, month: number, today: number): string {
  if (table.empty) return "";
  let html = "";
  for (let m = monthOf(table.first); m <= monthOf(table.end(today)); m = addMonths(m, 1)) {
    const year = !html || new Date(m).getUTCMonth() === 0;
    html += `<a href="/timetable?month=${monthKey(m)}" data-month="${monthKey(m)}"${m === month ? ' aria-current="true"' : ""}>${formatDay(m, { month: "short", ...(year && { year: "numeric" }) })}</a>`;
  }
  return html;
}

/* ---------- new times ---------- */

const SUNRISE = 1, DHUHR = 2, MAGHRIB = 4;

/**
 * Whether a Jama’ah time starts on this day: whether the same prayer had another time when it was last held. So
 * Jumu’ah is compared with the last Jumu’ah and Dhuhr with the last Dhuhr, which may have different times.
 * Maghrib moves daily with the sun, so it is never new. Fajr does the same in Ramadan. It is new when that starts and
 * when it ends, and when the clocks change in between.
 */
export function isNew(table: Timetable, day: Day, i: number): boolean {
  if (i === MAGHRIB || day.jamaat[i] == null) return false;
  // At the start of the timetable there is nothing to compare with.
  const last = lastHeld(table, day, i);
  return last != null && last.jamaat[i] !== day.jamaat[i] && !movedAlong(table, last, day, i, "jamaat");
}

const HEADINGS = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];

/** The prayers that get a new Jama’ah time on this day. */
const newOn = (table: Timetable, day: Day): number[] => COLUMNS.filter((i) => isNew(table, day, i));

const pill = (day: Day, i: number): string => `<i class="pill">${time12(day.jamaat[i]!)}</i>`;

/**
 * The month's new times, in a box that is the same on every screen and in every month. It opens to a small table, with
 * a column for every prayer that gets a new time in this month. Where that prayer has no new time on a day, there is a
 * dot if it keeps its time, and the time itself, not in gold, if it is only moving along with the sun.
 */
function newsHtml(table: Timetable, days: Day[]): string {
  const news = days.map((day) => ({ day, on: newOn(table, day) })).filter(({ on }) => on.length);
  if (!news.length) return noNews(table, days);
  const columns = COLUMNS.filter((i) => news.some(({ on }) => on.includes(i))).map((i) => {
    // A month in which only Jumu’ah gets a new time says so on top. When Dhuhr does too, the word stands under the time.
    const names = new Set(news.filter(({ on }) => on.includes(i)).map(({ day }) => day.names[i]!));
    return { i, name: names.size === 1 ? [...names][0]! : HEADINGS[i]! };
  });
  const cell = (day: Day, i: number, name: string, time: string): string =>
    day.names[i] === name || i !== DHUHR ? `<td>${time}</td>` : `<td class="two">${time}<small>${day.names[i]}</small></td>`;
  const other = (day: Day, i: number, name: string): string => {
    if (day.jamaat[i] == null) return "<td></td>";
    return lastHeld(table, day, i)?.jamaat[i] === day.jamaat[i] ? '<td class="same"><i class="vh">no change</i></td>' : cell(day, i, name, `<i class="vh">not new, </i>${time12(day.jamaat[i]!)}`);
  };
  const lines = news.map(({ day, on }) => `<tr><th scope="row"><span class="wd">${formatDay(day.ms, { weekday: "short" })}</span> <b>${new Date(day.ms).getUTCDate()}</b></th>` +
    columns.map(({ i, name }) => (on.includes(i) ? cell(day, i, name, pill(day, i)) : other(day, i, name))).join("") + "</tr>").join("");
  return `<details class="mnew"><summary><span><b>New Jama’ah times</b> on ${news.length} day${news.length === 1 ? "" : "s"}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg></summary>
<table><colgroup><col class="w-n">${columns.map(() => "<col>").join("")}</colgroup><thead><tr><th scope="col">Date</th>${columns.map(({ name }) => `<th scope="col">${name}</th>`).join("")}</tr></thead><tbody>${lines}</tbody></table></details>`;
}

function noNews(table: Timetable, days: Day[]): string {
  // Times can be added before their Jama’ah times are, and those days say nothing about changes.
  const without = days.filter((day) => COLUMNS.some((i) => i !== SUNRISE && day.jamaat[i] == null)).length;
  const none = without === days.length && days.every((day) => day.jamaat.every((t) => t == null));
  const said = without ? `${none ? "The" : "Some"} Jama’ah times for this month haven’t been added yet` : "No Jama’ah changes this month";
  // The next change after this month, so that nobody is caught out by the first Friday of the next one.
  let next = "";
  for (let ms = days[days.length - 1]!.ms + DAY_MS; !next && ms <= table.last; ms += DAY_MS) {
    const day = table.day(ms), on = newOn(table, day);
    if (on.length) next = `<span>Next: <b>${formatDay(ms, { weekday: "short", day: "numeric", month: "short" })}</b> ${on.map((i) => `<span class="nw">${day.names[i]} ${pill(day, i)}</span>`).join(" ")}</span>`;
  }
  return `<p class="mnew"><b>${said}</b>${next}</p>`;
}

/* ---------- the table ---------- */

const HEAD = `<colgroup><col class="w-d"><col class="w-h"><col><col class="w-s"><col><col><col><col></colgroup>
<thead><tr><th scope="col">Date</th><th scope="col" class="hj">Hijri</th>${HEADINGS.map((name, i) =>
  `<th scope="col">${name}${i === SUNRISE ? "" : "<small><span>Begins</span> <b>Jama’ah</b></small>"}</th>`).join("")}</tr></thead>`;

function row(table: Timetable, day: Day, today: number, shift: number, first: boolean, last: boolean): string {
  const h = hijri(day.ms, shift), isToday = day.ms === today, jumuah = day.names[DHUHR] === "Jumu’ah", yesterday = table.day(day.ms - DAY_MS), tomorrow = table.day(day.ms + DAY_MS);
  const cells = COLUMNS.map((i) => {
    const begins = `<span class="be">${i === SUNRISE ? "" : '<i class="vh">begins </i>'}${time12(day.begins[i]!)}</span>`;
    if (i === SUNRISE) return `<td><div class="c one">${begins}</div></td>`;
    const jamaat = day.jamaat[i], fresh = isNew(table, day, i), friday = jumuah && i === DHUHR;
    const starts = first || yesterday.jamaat[i] == null, ends = last || tomorrow.jamaat[i] == null;
    const lane = jamaat == null ? "" : `<i class="lane${starts ? " s" : ""}${ends ? " e" : ""}"></i>`;
    const time = jamaat == null ? "" : `<span class="ja${fresh ? " new" : ""}">${friday ? "" : '<i class="vh">Jama’ah </i>'}<i>${time12(jamaat)}</i>${friday ? "<small>Jumu’ah</small>" : ""}</span>`;
    return `<td><div class="c">${lane}${begins}${time}</div></td>`;
  }).join("");
  const date = `<span class="wd">${formatDay(day.ms, { weekday: "short" })}</span> <b>${new Date(day.ms).getUTCDate()}</b>`;
  return `<tr class="day-row${isToday ? " now" : ""}${jumuah ? " fr" : ""}${day.ms < today ? " past" : ""}"${isToday ? ' id="today-row" aria-current="date"' : ""}>` +
    `<th scope="row"><a class="d" href="/${isToday ? "" : `?date=${toDate(day.ms)}`}"><span>${date}</span><small>${isToday ? "Today" : `${h.day} ${h.brief}`}</small></a></th>` +
    `<td class="hj">${isToday ? '<b class="tw">Today</b>' : ""}${h.day} ${h.short}</td>${cells}</tr>`;
}

/** What the month's Maghrib has in common. Only said when it is true of every day shown. */
export function maghribNote(days: Day[]): string {
  const waits = new Set(days.map((d) => (d.jamaat[MAGHRIB] ?? NaN) - d.begins[MAGHRIB]!)), [wait] = waits;
  return waits.size === 1 && wait! > 0 ? `Maghrib Jama’ah is ${wait} minute${wait === 1 ? "" : "s"} after Maghrib begins. ` : "";
}

/** Everything under the month's name. */
export function monthBody(table: Timetable, month: number, today: number, shift: number): string {
  const days = daysIn(table, month);
  if (!days.length) return `<p class="mnew">There are no times for this month yet.</p>`;
  const next = (day: Day | undefined, to: Day | undefined): boolean => !!day && !!to && to.ms - day.ms === DAY_MS;
  return `${newsHtml(table, days)}<p class="mkey"><span>Top: prayer begins</span><b>Bottom: Jama’ah</b></p>
<table class="mt" id="mt">${HEAD}<tbody>${days.map((day, n) => row(table, day, today, shift, !next(days[n - 1], day), !next(day, days[n + 1]))).join("\n")}</tbody></table>
<p class="mnote">${maghribNote(days)}Choose a date to open that day.</p>`;
}
