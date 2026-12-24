/**
 * The month as a calendar for the wall: one sheet of A4, drawn in millimetres and only ever seen on paper.
 * On top the masjid under this month's sun, below it every day's times.
 */

import { COLUMNS, type Day, type Timetable } from "../shared/day.ts";
import { hijri } from "../shared/hijri.ts";
import { escape } from "../shared/html.ts";
import { beside, daysIn, FAST, HEADINGS, isNew, maghribNote, missingNote, monthHead } from "../shared/month.ts";
import type { Site } from "../shared/site.ts";
import { sunOf } from "../shared/sun.ts";
import { DAY_MS, formatDay, time12, ukOffset, type Minutes } from "../shared/times.ts";
import { town } from "./town.ts";

const FAJR = 0, SUNRISE = 1, DHUHR = 2, ASR = 3, MAGHRIB = 4, ISHA = 5;

/* ---------- how the sheet is shared out, in millimetres ---------- */

export const WIDE = 210;
/** A hair less than A4, because a browser that rounds up would start a second page. */
const HIGH = 296.8;
/** Under the notes 14 mm stay empty, because many inkjet printers can’t reach the last 13. */
export const HEADING = 14;
const FOOT_LINE = 4.65, TIGHT_LINE = 3.8, FOOT_EDGES = 14 + 4.6, CLOCKS = 5.6;
/** How much taller a Friday is, for the word under its time. */
export const FRIDAY = 3.4;
/** The rows take what the picture leaves. Only a month with few days, such as the timetable's first, leaves more to the picture. */
const PICTURE = 60, TALLEST = 14;

/* ---------- the picture ---------- */

export const span = (minutes: number): string =>
  [[Math.floor(minutes / 60), "hour"], [minutes % 60, "minute"]].filter(([n]) => n).map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`).join(" ");

const nth = (n: number): string => n + ((n % 100 > 10 && n % 100 < 14 ? "" : ["", "st", "nd", "rd"][n % 10]) || "th");

/** What the daylight does this month, in a few words. */
function daylight(days: Day[]): string {
  const light = days.map((day) => day.at[MAGHRIB]! - day.at[SUNRISE]!), first = light[0]!, last = light[light.length - 1]!;
  const most = Math.max(...light), least = Math.min(...light);
  const from = new Date(days[0]!.ms).getUTCDate(), to = days[days.length - 1]!.ms, part = from > 1 || new Date(to + DAY_MS).getUTCDate() > 1;
  if (!part && most > first + 3 && most > last + 3) return `The longest day is ${span(most)}`;
  if (!part && least < first - 3 && least < last - 3) return `The shortest day is ${span(least)}`;
  if (first === last) return "";
  return `The days ${last > first ? "grow" : "shorten"} by ${span(Math.abs(last - first))} ${part ? `from ${from} to ${formatDay(to, { day: "numeric", month: "short" })}` : "this month"}`;
}

/** The sun's own path for every day of the month, over the town. The night runs under the ground. */
function picture(days: Day[], head: number, long: boolean): string {
  // A larger picture has a larger town, and slightly larger words.
  const big = Math.min(1.9, head / PICTURE), text = 1 + (big - 1) * 0.3;
  const ground = head - 10.6 * text, horizon = ground - 5.6 * big;
  // When the clocks go forward, the last days stand aside to the right. The suns and their names stand there too, at the open end of the path.
  const turn = days.findIndex((_, n) => clocks(days, n)), later = clocks(days, turn) > 0, last = days[days.length - 1]!;
  const shown = later ? last : days[Math.floor((days.length - 1) / 2)]!, at = shown.at;
  // As wide as the names at both ends allow.
  const room = WIDE / 2 - 13 - 7.5 * text, hour = Math.min(8.3 * (1 + (big - 1) * 0.6), room / (Math.max(760 - at[FAJR]!, at[ISHA]! - 760) / 60));
  const x = (m: Minutes): number => WIDE / 2 + ((m - 760) / 60) * hour;
  // High suns are drawn a little lower than they are, so that June stays on the sheet and December still has an arc.
  const above = (degrees: number): number => horizon - Math.max(0, degrees) ** 0.8 * 0.89 * big;
  /** The ends of the path go down behind the roofs. */
  const behind = (degrees: number): number => above(degrees) - Math.min(0, degrees) * 1.2 * big;
  const below = (degrees: number): number => ground - Math.min(0, degrees) * 0.42 * text;
  const line = (day: Day, from: Minutes, to: Minutes, y: (degrees: number) => number): string => {
    const sun = sunOf(day), steps = Math.ceil((to - from) / 6);
    return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps).map((m, i) => `${i ? "L" : "M"}${x(m).toFixed(2)} ${y(sun.height(m)).toFixed(2)}`).join("");
  };

  const place = (i: number): [number, number] => [x(at[i]!), (i === FAJR || i === ISHA ? below : above)(sunOf(shown).height(at[i]!))];
  const sun = (i: number, r: number): string => {
    const [cx, cy] = place(i), night = i === FAJR || i === ISHA;
    return `<circle class="${night ? "p-moon" : "p-sun"}" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r * text}"/>`;
  };
  const label = (i: number, dx: number, dy: number, anchor: string): string => {
    const [lx, ly] = place(i), night = i === FAJR || i === ISHA;
    return `<text${night ? ' class="p-white"' : ""} x="${(lx + dx * text).toFixed(2)}" y="${(ly + dy * text).toFixed(2)}" text-anchor="${anchor}">${HEADINGS[i]}</text>`;
  };

  // Says under the part of the path that has no suns which days it belongs to.
  let aside = "";
  if (turn > 0) {
    const day = later ? days[0]! : last, m = day.at[MAGHRIB]! - 100, date = new Date(days[later ? turn - 1 : turn]!.ms).getUTCDate();
    aside = `<text class="p-small" x="${(x(m) - 3.4).toFixed(2)}" y="${(above(sunOf(day).height(m)) + 3).toFixed(2)}" text-anchor="end">${later ? "until" : days[turn] === last ? "on" : "from"} the ${nth(date)}</text>`;
  }

  // The masjid stands a little to the left, so that a low winter sun is not behind its dome.
  const scale = 0.095 * big, left = WIDE / 2 - 2.94 * hour - 1109 * scale;
  const streets = [-2297, 0, 2297].map((dx) => `<use href="#p-town" x="${dx}"/>`).join("");
  const words = daylight(days), noon = (x(at[SUNRISE]!) + x(at[MAGHRIB]!)) / 2;
  return `<svg class="p-sky" aria-hidden="true" viewBox="0 0 ${WIDE} ${head.toFixed(2)}" style="height:${head.toFixed(2)}mm"><defs><g id="p-town">${town()}</g></defs>
<path class="p-path" d="${days.map((day) => line(day, day.at[SUNRISE]!, day.at[MAGHRIB]!, behind)).join("")}"/>${sun(SUNRISE, 2.4)}${sun(MAGHRIB, 2.4)}
<g transform="translate(${left.toFixed(2)} ${(ground - 160 * scale).toFixed(2)}) scale(${scale})">${streets}</g>
<rect class="p-ground" y="${(ground - 0.1).toFixed(2)}" width="${WIDE}" height="${(head - ground + 0.1).toFixed(2)}"/>
<path class="p-night" d="${line(shown, at[FAJR]!, at[SUNRISE]!, below)}${line(shown, at[MAGHRIB]!, at[ISHA]!, below)}"/>
${sun(DHUHR, 3)}${sun(ASR, 2.4)}${sun(FAJR, 1.7)}${sun(ISHA, 1.7)}
<g style="font-size:${(3.6 * text).toFixed(2)}px">${label(FAJR, -3, 1.2, "end")}${label(SUNRISE, -3.4, -1.9, "end")}${!long ? label(DHUHR, 0, -4.4, "middle") : place(DHUHR)[1] < 30 ? label(DHUHR, 0, 6.8, "middle") : label(DHUHR, 3.4, -2.9, "start")}${label(ASR, 3.2, -2.1, "start")}${label(MAGHRIB, 3.4, -1.9, "start")}${label(ISHA, 3, 1.2, "start")}
<text class="p-white p-light" x="${noon.toFixed(2)}" y="${((ground + head) / 2 + 1.2 * text).toFixed(2)}" text-anchor="middle">${words}</text></g>${aside}</svg>`;
}

/* ---------- the times ---------- */

/** Minutes the UK clocks moved between this day and the one printed before it: 60 forward in March, -60 back in October. */
const clocks = (days: Day[], n: number): number => (days[n - 1] && days[n] ? ukOffset(days[n]!.ms + DAY_MS / 2) - ukOffset(days[n - 1]!.ms + DAY_MS / 2) : 0);

export const isJumuah = (day: Day): boolean => day.names[DHUHR] === "Jumu’ah";

const text = (m: Minutes | null | undefined): string => (m == null ? "" : time12(m));

/** The times of one of these days. `fast` gives a lane of their own to the two that a fast begins and ends with. */
export function sheetCells(days: Day[], n: number, fresh: (i: number) => boolean, fast = false): string {
  const day = days[n]!;
  // A lane ends where days are missing, as on the month page, and not where a time is new.
  const before = clocks(days, n) ? undefined : beside(day, days[n - 1]), after = clocks(days, n + 1) ? undefined : beside(day, days[n + 1]);
  const lane = (kind: string, starts: boolean, ends: boolean): string => `<i class="p-l${kind}${starts ? " p-s" : ""}${ends ? " p-e" : ""}"></i>`;
  return COLUMNS.map((i) => {
    // The beginning times stand right under each other, and the column of them in the middle.
    const wide = days.some((d) => text(d.begins[i]).length > 4) ? "2.33em" : "1.81em", begins = `<span style="width:${wide}">${text(day.begins[i])}</span>`;
    const first = fast && FAST[i] ? `<td class="p-fast">${lane("", !before, !after)}<b>${begins}</b></td>` : `<td>${begins}</td>`;
    if (i === SUNRISE) return first;
    const none = day.jamaat[i] == null;
    return `${first}<td class="p-j${fresh(i) ? " p-new" : ""}">${none ? "" : lane("", before?.jamaat[i] == null, after?.jamaat[i] == null)}<b><span>${text(day.jamaat[i])}</span></b>${!none && i === DHUHR && isJumuah(day) ? "<small>Jumu’ah</small>" : ""}</td>`;
  }).join("<td></td>");
}

/** `under` is what stands below the name of each prayer, over its beginning times, and `about` over the two columns about the day. */
export function sheetTable(widths: number[], under: (i: number) => string, rows: string, about = ["", ""]): string {
  const names = HEADINGS.map((name, i) => `<th${i === SUNRISE ? "" : ' colspan="2"'}>${name}</th>`).join("<th></th>");
  const kinds = HEADINGS.map((_, i) => (i === SUNRISE ? "<th></th>" : `<th>${under(i)}</th><th><b>Jama’ah</b></th>`)).join("<th></th>");
  return `<table><colgroup>${widths.map((w) => `<col style="width:${w}mm">`).join("")}</colgroup>
<thead><tr><th></th><th></th>${names}</tr><tr>${about.map((name) => `<th>${name}</th>`).join("")}${kinds}</tr></thead><tbody>${rows}</tbody></table>`;
}

/** The widths of the columns: the date, the Hijri date, and for each prayer when it begins, its Jama’ah and the space after them. */
const COLS = [15, 24.2, 11.4, 13.4, 1.4, 15, 1.4, 12.4, 13.8, 2.2, 11.4, 13.4, 2.2, 11.4, 13.4, 2.2, 11.4, 13.4];

function times(table: Timetable, days: Day[], shift: number): string {
  const rows = days.map((day, n) => {
    const h = hijri(day.ms, shift), named = n === 0 || h.day === 1, moved = clocks(days, n);
    const change = moved ? `<tr class="p-clocks"><td colspan="2"></td><td colspan="${COLS.length - 2}">The clocks go ${moved > 0 ? "forward" : "back"} 1 hour${beside(day, days[n - 1]) ? " overnight" : ""}</td></tr>` : "";
    return `${change}<tr${isJumuah(day) ? ' class="p-fri"' : ""}><td class="p-d"><i>${formatDay(day.ms, { weekday: "short" })}</i><b>${new Date(day.ms).getUTCDate()}</b></td>` +
      `<td class="p-h${named ? " p-named" : ""}"><span>${h.day}</span>${named ? h.short : ""}</td>${sheetCells(days, n, (i) => isNew(table, day, i))}</tr>`;
  }).join("");
  return sheetTable(COLS, () => "Begins", rows);
}

/* ---------- the notes ---------- */

/** What the gold means, beside the first new time as an example. */
export function goldNote(days: Day[], fresh: (day: Day, i: number) => boolean): string {
  for (const day of days) for (const i of COLUMNS) if (fresh(day, i)) return `<b class="p-key">${time12(day.jamaat[i]!)}</b> A new Jama’ah time starts on this day`;
  return "";
}

export function jumuahNote(table: Timetable, days: Day[]): string {
  const fridays = days.filter(isJumuah), jumuah = new Set(fridays.map((day) => day.jamaat[DHUHR]));
  if (jumuah.size !== 1 || !days.every((day) => !day.friday || isJumuah(day))) return "";
  // Jumu’ah can be new while Dhuhr has had the same time for days, as after the clocks change.
  return `Jumu’ah is ${isNew(table, fridays[0]!, DHUHR) ? "now " : ""}at ${time12(fridays[0]!.jamaat[DHUHR]!)} ${fridays.length > 1 ? "every Friday" : "on Friday"}`;
}

const notes = (table: Timetable, days: Day[]): string[] =>
  [goldNote(days, (day, i) => isNew(table, day, i)), jumuahNote(table, days), maghribNote(days).replace(/\. $/, ""), missingNote(days)].filter(Boolean);

/** Lines of this many letters fit beside the notes, also in capitals. */
const LETTERS = 50;

/** How many lines a text takes, broken between its words. */
function linesOf(text: string): number {
  let lines = 1, used = 0;
  for (const { length } of text.split(/\s+/)) {
    if (used && used + 1 + length > LETTERS) lines++, used = 0;
    used += (used ? 1 : 0) + length;
    while (used > LETTERS) lines++, used -= LETTERS;
  }
  return lines;
}

/** How large the mosque's name is, in points. A long one is smaller, or its last line would reach the sun of the summer. */
function nameSize(name: string): number {
  // A capital is about as wide as 1.3 other letters.
  const wide = [...name].reduce((sum, letter) => sum + (letter === letter.toLowerCase() ? 1 : 1.3), 0);
  return wide < 36 ? 15 : wide < 66 ? 12 : 10.5;
}

interface Sheet {
  /** A class for the styles of this kind of sheet. */
  kind?: string;
  site: Site;
  host: string;
  /** Its name, large and small. */
  title: [string, string];
  /** What stands under the name. */
  under: string;
  /** How many days it has, and how much height the table takes besides theirs. */
  rows: number;
  besides: number;
  table: string;
  /** The notes at the bottom on the left. */
  notes: string[];
  picture(head: number): string;
}

/** A sheet of paper with a picture on top, a row for every day and the notes at the bottom. */
export function sheet({ kind, site, host, title, under, rows, besides, table, notes: left, picture }: Sheet): string {
  const contact = [site.phone, site.email].filter(Boolean), oneLine = contact.join("   ");
  const right = [site.address, ...(oneLine.length > LETTERS ? contact : [oneLine]), host].filter(Boolean);
  const lines = Math.max(left.length, right.reduce((sum, text) => sum + linesOf(text), 0));

  // The browser can't make the rows of a full month low enough for more lines than this, so the lines are lower instead.
  const tight = lines > 7, foot = FOOT_EDGES + lines * (tight ? TIGHT_LINE : FOOT_LINE);
  const rest = HIGH - foot - besides;
  const row = Math.min(TALLEST, (rest - PICTURE) / rows), head = rest - row * rows;
  // The browser adds no address and no date where the paper has no margin. Only with a sheet: without one, the page itself is printed.
  return `<style>@page{size:A4 portrait;margin:0}</style><div class="sheet${kind ? ` ${kind}` : ""}${head > 80 ? " p-few" : ""}" style="--row:${row.toFixed(3)}mm;--fri:${(row + FRIDAY).toFixed(3)}mm">
<div class="p-head" style="height:${head.toFixed(2)}mm">${picture(head)}
<p class="p-month"><b>${title[0]}</b> ${title[1]}</p><p class="p-hijri">${under}</p>
<p class="p-name" style="font-size:${nameSize(site.name)}pt">${escape(site.name)}<img src="/logo.svg" alt=""></p></div>
${table}
<div class="p-foot${tight ? " p-tight" : ""}"><p>${left.join("<br>")}</p><p>${right.map(escape).join("<br>")}</p></div></div>`;
}

/** The sheet of a month, or nothing for a month without times. */
export function paper(table: Timetable, month: number, site: Site, host: string): string {
  const days = daysIn(table, month);
  if (!days.length) return "";
  const { title, note } = monthHead(table, month, site.hijriShift);
  return sheet({
    site, host, title: title.split(" ") as [string, string], under: note.replace(" and ", " and<br>"),
    rows: days.length, besides: HEADING + days.filter(isJumuah).length * FRIDAY + (days.some((_, n) => clocks(days, n)) ? CLOCKS : 0),
    table: times(table, days, site.hijriShift), notes: notes(table, days), picture: (head) => picture(days, head, title.length > 11),
  });
}
