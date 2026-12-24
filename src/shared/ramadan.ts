/** Ramadan's own calendar: every fast on one page, with the end of Suhoor and Iftar before all other times. */

import { COLUMNS, movedAlong, movesOn, type Day, type Timetable } from "./day.ts";
import { hijri } from "./hijri.ts";
import { litMoon } from "./moon.ts";
import { beside, dayPath, dayRow, isNew, missingNote, tableHead, timeCells, waitNote } from "./month.ts";
import { DAY_MS, formatDay, longDate, time12, toMs, type Minutes } from "./times.ts";

const RAMADAN = 9, FAJR = 0, MAGHRIB = 4, ISHA = 5;

/** The moon decides on the evening of the 29th whether there is a 30th. */
const LONGEST = 30;

export interface Fast {
  /** 1 to 30. */
  n: number;
  day: Day;
}

export interface Ramadan {
  /** The Hijri year. */
  year: number;
  /** Its first day, whether or not the timetable has it. */
  start: number;
  /** Its days that the timetable has. */
  fasts: Fast[];
}

/** The first day, as calculated, of the Ramadan that this day is in, or else of the next one. */
function calculated(ms: number): number {
  const h = hijri(ms);
  if (h.number === RAMADAN) return ms - (h.day - 1) * DAY_MS;
  // About its tenth day, and so well inside it, however long the months before it are.
  const inside = ms + Math.round(((RAMADAN - h.number + 12) % 12) * 29.53 + 10 - h.day) * DAY_MS;
  return inside - (hijri(inside).day - 1) * DAY_MS;
}

/** The day the office has chosen counts for the Ramadan it is next to, so it doesn’t have to be put back for the next. */
const moved = (start: number, chosen: string): number => (chosen && Math.abs(toMs(chosen) - start) <= 2 * DAY_MS ? toMs(chosen) : start);

export interface Start {
  calculated: number;
  /** The same, or what the office has made of it. */
  start: number;
}

/** When the Ramadan that is on or comes next starts. `chosen` is what the office has set, yyyy-mm-dd or empty. */
export function startOf(today: number, chosen: string): Start {
  // It can be over a few days later than calculated.
  const on = calculated(today - 3 * DAY_MS), start = moved(on, chosen);
  if (start + (LONGEST - 1) * DAY_MS >= today) return { calculated: on, start };
  const next = calculated(on + 60 * DAY_MS);
  return { calculated: next, start: moved(next, chosen) };
}

/**
 * The Ramadan that is on or comes next, if visitors can turn to its first day: next year's from December, like its
 * months. Until then it is the last one, as long as the timetable still goes back to its first day. Null when there is
 * neither.
 */
export function ramadanOf(table: Timetable, today: number, chosen: string): Ramadan | null {
  if (table.empty) return null;
  const next = startOf(today, chosen), last = moved(calculated(next.calculated - 360 * DAY_MS), chosen);
  for (const start of [next.start, last]) {
    if (start === last ? table.first > last : start > table.end(today)) continue;
    const fasts: Fast[] = [];
    for (let n = 1; n <= LONGEST; n++) {
      const day = table.day(start + (n - 1) * DAY_MS);
      if (day.known) fasts.push({ n, day: n < LONGEST ? day : perhaps(table, day, table.day(day.ms - 2 * DAY_MS)) });
    }
    if (fasts.length) return { year: hijri(start + 9 * DAY_MS).year, start, fasts };
  }
  return null;
}

/**
 * The 30th, which is only fasted if the moon isn’t seen. Until then the timetable may have the times of an ordinary day
 * for it, or none that are meant for Ramadan. So its Jama’ah times are left out, unless they go on like the 28th’s. Not
 * the 29th’s, because that is an ordinary day too when Ramadan starts a day later than the timetable thinks.
 */
function perhaps(table: Timetable, day: Day, before: Day): Day {
  const goesOn = [FAJR, MAGHRIB].every((i) => day.jamaat[i] === before.jamaat[i] || movedAlong(table, before, day, i, "jamaat"));
  return goesOn ? day : { ...day, jamaat: day.jamaat.map(() => null) };
}

/**
 * A new Jama’ah time, on any day but the first: this calendar has nothing before it to compare with. So on the second
 * day a Fajr that moves with the sun isn’t new either. The month calls it new when the first day still had the old time.
 */
export const isNewIn = (table: Timetable, { start }: Ramadan, day: Day, i: number): boolean =>
  day.ms > start && isNew(table, day, i) && !(day.ms === start + DAY_MS && movesOn(table, table.day(start), i, "jamaat"));

/* ---------- its dates ---------- */

const SHORT = { day: "numeric", month: "long" } as const;

/** Once it has begun, only its end still depends on the moon, and that stands beside Eid. */
export function ramadanHead(ramadan: Ramadan | null, today: number): { title: string; note: string } {
  if (!ramadan) return { title: "Ramadan", note: "" };
  const { year, start } = ramadan, last = start + (LONGEST - 2) * DAY_MS, crosses = new Date(start).getUTCFullYear() !== new Date(last).getUTCFullYear();
  const dates = `${formatDay(start, { ...SHORT, ...(crosses && { year: "numeric" }) })} to ${formatDay(last, { ...SHORT, year: "numeric" })}`;
  return { title: `Ramadan ${year}`, note: today < start ? `${dates}, depending on the moon` : dates };
}

export function eidText({ start }: Ramadan, today: number): string {
  const thirtieth = start + (LONGEST - 1) * DAY_MS;
  return `${longDate(thirtieth)}, or ${longDate(thirtieth + DAY_MS)} if the moon ${today < thirtieth ? "isn’t" : "wasn’t"} seen on ${formatDay(thirtieth - DAY_MS, { weekday: "long" })} evening`;
}

export interface NextFast {
  fast: Fast;
  /** "Today, 13 Ramadan" */
  when: string;
}

/** The fast that people are in or getting ready for. From when Isha begins, that is the next day’s. */
export function nextFast({ fasts }: Ramadan, today: number, minutes: Minutes): NextFast | null {
  const on = (ms: number): Fast | undefined => fasts.find(({ day }) => day.ms === ms);
  const now = on(today);
  if (now && minutes < now.day.begins[ISHA]!) return { fast: now, when: now.n < LONGEST ? `Today, ${now.n} Ramadan` : "Today, if the moon wasn’t seen" };
  const next = on(today + DAY_MS);
  if (next) return { fast: next, when: next.n < LONGEST ? `Tomorrow, ${next.n} Ramadan` : "Tomorrow, if the moon isn’t seen" };
  const first = fasts[0]!;
  return first.day.ms > today ? { fast: first, when: `${first.n === 1 ? "First fast, " : ""}${longDate(first.day.ms)}` } : null;
}

/* ---------- the top of the page ---------- */

/** A moon for every day, in an arch over the masjid. The one of `now` is larger. */
export function moonArch({ start }: Ramadan, now: number | null): string {
  let html = "";
  for (let n = 1; n <= LONGEST; n++) {
    const x = 560 + (n - 15.5) * 36.4, y = 27 + 112 * ((x - 560) / 545) ** 2, r = 12.5;
    html += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})${n === now ? " scale(1.65)" : ""}"${n === now ? ' class="on"' : now && n < now ? ' class="gone"' : ""}><circle r="${r}"/><path d="${litMoon(start + (n - 1) * DAY_MS, r)}"/></g>`;
  }
  return html;
}

export function fastText(next: NextFast | null): string {
  if (!next) return "";
  const time = (name: string, m: Minutes): string => `<div><dt>${name}</dt><dd>${time12(m)}<small>${m < 720 ? "am" : "pm"}</small></dd></div>`;
  return `<p>${next.when}</p><dl>${time("Suhoor ends", next.fast.day.begins[FAJR]!)}${time("Iftar", next.fast.day.begins[MAGHRIB]!)}</dl>`;
}

/* ---------- the table ---------- */

const HEAD = tableHead('<th scope="col" class="rn">Ramadan</th><th scope="col" class="hj">Date</th>', true);

export function ramadanNotes({ fasts }: Ramadan): string {
  // The 30th may have the times of an ordinary day, or none.
  const days = fasts.filter(({ n }) => n < LONGEST).map(({ day }) => day);
  const missing = [days.length < LONGEST - 1 && "Some days haven’t been added yet", missingNote(days)].filter(Boolean).map((note) => `${note}. `).join("");
  return waitNote(days, FAJR, "Suhoor ends") + waitNote(days, MAGHRIB, "Iftar") + missing;
}

/** What the gold means, beside the first new time as an example. */
function gold(table: Timetable, ramadan: Ramadan): string {
  for (const { day } of ramadan.fasts) for (const i of COLUMNS) if (isNewIn(table, ramadan, day, i)) return `<i class="pill">${time12(day.jamaat[i]!)}</i> is a new Jama’ah time. `;
  return "";
}

/** Everything under the arch of moons. */
export function ramadanBody(table: Timetable, ramadan: Ramadan | null, today: number): string {
  if (!ramadan) return `<p class="mnew">There are no times for Ramadan yet.</p>`;
  const { fasts } = ramadan;
  const rows = fasts.map(({ n, day }, at) => {
    const isToday = day.ms === today, or = n === LONGEST ? "or Eid" : "", date = formatDay(day.ms, { weekday: "short", day: "numeric", month: "short" });
    const cells = timeCells(day, beside(day, fasts[at - 1]?.day), beside(day, fasts[at + 1]?.day), (i) => isNewIn(table, ramadan, day, i), true);
    return dayRow(day, today, `<th scope="row"><a class="d" href="${dayPath(day, today)}"><b>${n}</b>${or ? `<i>${or}</i>` : ""}<small>${isToday ? "Today" : date}</small></a></th>` +
      `<td class="hj">${isToday ? '<b class="tw">Today</b>' : ""}${date}</td>${cells}`);
  }).join("\n");
  return `<p class="mkey"><span>Top: prayer begins</span><b>Bottom: Jama’ah</b></p>
<table class="mt" id="mt">${HEAD}<tbody>${rows}</tbody></table>
<p class="mnew eid"><b>Eid al-Fitr</b><span>${eidText(ramadan, today)}</span></p>
<p class="mnote">${gold(table, ramadan)}${ramadanNotes(ramadan)}Choose a date to open that day.</p>`;
}
