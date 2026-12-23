/**
 * The month as a calendar for the wall: one sheet of A4, drawn in millimetres and only ever seen on paper.
 * On top the masjid under this month's sun, below it every day's times.
 */

import { COLUMNS, type Day, type Timetable } from "../shared/day.ts";
import { hijri } from "../shared/hijri.ts";
import { escape } from "../shared/html.ts";
import { daysIn, isNew, maghribNote, monthHead } from "../shared/month.ts";
import type { Site } from "../shared/site.ts";
import { sunOf } from "../shared/sun.ts";
import { DAY_MS, formatDay, time12, ukOffset, type Minutes } from "../shared/times.ts";
import { town } from "./town.ts";

const FAJR = 0, SUNRISE = 1, DHUHR = 2, ASR = 3, MAGHRIB = 4, ISHA = 5;
const HEADINGS = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];

/* ---------- how the sheet is shared out, in millimetres ---------- */

const WIDE = 210;
/** A hair less than A4, because a browser that rounds up would start a second sheet. */
const HIGH = 296.8;
const HEADING = 14, FOOT_LINE = 4.65, FOOT_EDGES = 15, CLOCKS = 5.6;
/** How much taller a Friday is, for the word under its time. */
const FRIDAY = 3.4;
/** The rows take what the picture leaves. Only a month with few days, such as the timetable's first, leaves more to the picture. */
const PICTURE = 62, TALLEST = 14;

/* ---------- the picture ---------- */

const span = (minutes: number): string =>
  [[Math.floor(minutes / 60), "hour"], [minutes % 60, "minute"]].filter(([n]) => n).map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`).join(" ");

/** What the daylight does this month, in a few words. */
function daylight(days: Day[]): string {
  const light = days.map((day) => day.at[MAGHRIB]! - day.at[SUNRISE]!), first = light[0]!, last = light[light.length - 1]!;
  const most = Math.max(...light), least = Math.min(...light);
  const from = new Date(days[0]!.ms).getUTCDate(), to = days[days.length - 1]!.ms, part = from > 1 || new Date(to + DAY_MS).getUTCDate() > 1;
  if (!part && most > first + 3 && most > last + 3) return `The longest day is ${span(most)}`;
  if (!part && least < first - 3 && least < last - 3) return `The shortest day is ${span(least)}`;
  if (first === last) return "";
  return `The days ${last > first ? "grow" : "shorten"} by ${span(Math.abs(last - first))} ${part ? `from ${from} to ${formatDay(to, { day: "numeric", month: "long" })}` : "this month"}`;
}

/** The sun's own path for every day of the month, over the town. The night runs under the ground. */
function picture(days: Day[], head: number, long: boolean): string {
  // A larger picture has a larger town, and slightly larger words.
  const big = Math.min(1.9, head / PICTURE), text = 1 + (big - 1) * 0.3;
  const ground = head - 10.6 * text, horizon = ground - 5.6 * big;
  const x = (m: Minutes): number => WIDE / 2 + ((m - 760) / 60) * 8.3 * (1 + (big - 1) * 0.6);
  // High suns are drawn a little lower than they are, so that June stays on the sheet and December still has an arc.
  const above = (degrees: number): number => horizon - Math.max(0, degrees) ** 0.8 * 0.93 * big;
  const below = (degrees: number): number => ground - Math.min(0, degrees) * 0.42 * text;
  const line = (day: Day, from: Minutes, to: Minutes, y: (degrees: number) => number): string => {
    const sun = sunOf(day), steps = Math.ceil((to - from) / 6);
    return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps).map((m, i) => `${i ? "L" : "M"}${x(m).toFixed(2)} ${y(sun.height(m)).toFixed(2)}`).join("");
  };

  const shown = days[Math.floor((days.length - 1) / 2)]!, at = shown.at;
  const place = (i: number): [number, number] => [x(at[i]!), (i === FAJR || i === ISHA ? below : above)(sunOf(shown).height(at[i]!))];
  const sun = (i: number, r: number): string => {
    const [cx, cy] = place(i), night = i === FAJR || i === ISHA;
    return `<circle class="${night ? "p-moon" : "p-sun"}" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r * text}"/>`;
  };
  const label = (i: number, dx: number, dy: number, anchor: string): string => {
    const [lx, ly] = place(i), night = i === FAJR || i === ISHA;
    return `<text${night ? ' class="p-white"' : ""} x="${(lx + dx * text).toFixed(2)}" y="${(ly + dy * text).toFixed(2)}" text-anchor="${anchor}">${HEADINGS[i]}</text>`;
  };

  // When the clocks change, the sun stands an hour aside from that day on.
  const moved = days.find((day, n) => n > 0 && clocks(day)), later = moved && clocks(moved) > 0;
  let aside = "";
  if (moved) {
    const last = days[days.length - 1]!, m = last.at[MAGHRIB]! - (later ? 195 : 100), n = new Date(moved.ms).getUTCDate();
    aside = `<text class="p-small" x="${(x(m) + (later ? 1.4 : -3.4)).toFixed(2)}" y="${(above(sunOf(last).height(m)) + (later ? -1 : 3)).toFixed(2)}" text-anchor="${later ? "start" : "end"}">${moved === last ? "on" : "from"} the ${n}${n === 31 ? "st" : "th"}</text>`;
  }

  // The masjid stands a little to the left, so that a low winter sun is not behind its dome.
  const scale = 0.095 * big, left = 105 - 24.4 * (1 + (big - 1) * 0.6) - 1109 * scale;
  const streets = [-2297, 0, 2297].map((dx) => `<use href="#p-town" x="${dx}"/>`).join("");
  const words = daylight(days), noon = (x(at[SUNRISE]!) + x(at[MAGHRIB]!)) / 2;
  return `<svg class="p-sky" aria-hidden="true" viewBox="0 0 ${WIDE} ${head.toFixed(2)}" style="height:${head.toFixed(2)}mm"><defs><g id="p-town">${town()}</g></defs>
<path class="p-path" d="${days.map((day) => line(day, day.at[SUNRISE]!, day.at[MAGHRIB]!, above)).join("")}"/>${sun(SUNRISE, 2.4)}${sun(MAGHRIB, 2.4)}
<g transform="translate(${left.toFixed(2)} ${(ground - 160 * scale).toFixed(2)}) scale(${scale})">${streets}</g>
<rect class="p-ground" y="${(ground - 0.1).toFixed(2)}" width="${WIDE}" height="${(head - ground + 0.1).toFixed(2)}"/>
<path class="p-night" d="${line(shown, at[FAJR]!, at[SUNRISE]!, below)}${line(shown, at[MAGHRIB]!, at[ISHA]!, below)}"/>
${sun(DHUHR, 3)}${sun(ASR, 2.4)}${sun(FAJR, 1.7)}${sun(ISHA, 1.7)}
<g style="font-size:${(3.6 * text).toFixed(2)}px">${label(FAJR, -3, 1.2, "end")}${label(SUNRISE, -3.4, -1.9, "end")}${long ? label(DHUHR, 3.4, -2.2, "start") : label(DHUHR, 0, -4.4, "middle")}${later ? label(ASR, -5, 5.4, "end") + label(MAGHRIB, -9.5, -1.9, "end") : label(ASR, 3.4, -0.8, "start") + label(MAGHRIB, 3.4, -1.9, "start")}${label(ISHA, 3, 1.2, "start")}
<text class="p-white p-light" x="${noon.toFixed(2)}" y="${((ground + head) / 2 + 1.2 * text).toFixed(2)}" text-anchor="middle">${words}</text></g>${aside}</svg>`;
}

/* ---------- the times ---------- */

/** Minutes the UK clocks moved in the night before this day: 60 forward in March, -60 back in October. */
const clocks = (day: Day): number => ukOffset(day.ms + DAY_MS / 2) - ukOffset(day.ms - DAY_MS / 2);

const isJumuah = (day: Day): boolean => day.names[DHUHR] === "Jumu’ah";

/** The widths of the columns: the date, the Hijri date, and for each prayer when it begins, its Jama’ah and the space after them. */
const COLS = [15, 24.2, 11.4, 13.4, 1.4, 15, 1.4, 12.4, 13.8, 2.2, 11.4, 13.4, 2.2, 11.4, 13.4, 2.2, 11.4, 13.4];

function times(table: Timetable, days: Day[], shift: number): string {
  const text = (m: Minutes | null | undefined): string => (m == null ? "" : time12(m));
  // Figures stand right under each other, and the column of them in the middle of its lane.
  const width = (list: string[]): string => (list.some((t) => t.length > 4) ? "2.33em" : "1.81em");
  const wide = COLUMNS.map((i) => [width(days.map((day) => text(day.begins[i]))), width(days.map((day) => text(day.jamaat[i])))] as const);
  const figures = (value: string, w: string): string => (value ? `<span style="width:${w}">${value}</span>` : "");

  const rows = days.map((day, n) => {
    const h = hijri(day.ms, shift), named = n === 0 || h.day === 1, before = days[n - 1], after = days[n + 1];
    const cells = COLUMNS.map((i) => {
      const begins = `<td>${figures(text(day.begins[i]), wide[i]![0])}</td>`;
      if (i === SUNRISE) return begins;
      const fresh = isNew(table, day, i), none = day.jamaat[i] == null;
      const starts = !before || fresh || before.jamaat[i] == null || (n > 0 && clocks(day)), ends = !after || isNew(table, after, i) || after.jamaat[i] == null || clocks(after);
      const lane = none ? "" : `<i class="p-l${starts ? " p-s" : ""}${ends ? " p-e" : ""}"></i>`;
      return `${begins}<td class="p-j${fresh ? " p-new" : ""}">${lane}<b>${figures(text(day.jamaat[i]), wide[i]![1])}</b>${isJumuah(day) && i === DHUHR ? "<small>Jumu’ah</small>" : ""}</td>`;
    }).join('<td></td>');
    const change = n > 0 && clocks(day) ? `<tr class="p-clocks"><td colspan="2"></td><td colspan="${COLS.length - 2}">The clocks go ${clocks(day) > 0 ? "forward" : "back"} 1 hour overnight</td></tr>` : "";
    return `${change}<tr${isJumuah(day) ? ' class="p-fri"' : ""}><td class="p-d"><i>${formatDay(day.ms, { weekday: "short" })}</i><b>${new Date(day.ms).getUTCDate()}</b></td>` +
      `<td class="p-h${named ? " p-named" : ""}"><span>${h.day}</span>${named ? h.short : ""}</td>${cells}</tr>`;
  }).join("");

  const names = HEADINGS.map((name, i) => `<th${i === SUNRISE ? "" : ' colspan="2"'}>${name}</th>`).join("<th></th>");
  const under = HEADINGS.map((_, i) => (i === SUNRISE ? "<th></th>" : "<th>Begins</th><th><b>Jama’ah</b></th>")).join("<th></th>");
  return `<table><colgroup>${COLS.map((w) => `<col style="width:${w}mm">`).join("")}</colgroup>
<thead><tr><th></th><th></th>${names}</tr><tr><th></th><th></th>${under}</tr></thead><tbody>${rows}</tbody></table>`;
}

/* ---------- the notes ---------- */

function notes(table: Timetable, days: Day[]): string[] {
  const lines = [], first = days.flatMap((day) => COLUMNS.filter((i) => isNew(table, day, i)).map((i) => day.jamaat[i]!))[0];
  if (first != null) lines.push(`<b class="p-key">${time12(first)}</b> A new Jama’ah time starts on this day`);
  const fridays = days.filter(isJumuah), jumuah = new Set(fridays.map((day) => day.jamaat[DHUHR]));
  if (jumuah.size === 1) lines.push(`Jumu’ah is at ${time12(fridays[0]!.jamaat[DHUHR]!)} ${fridays.length > 1 ? "every Friday" : "on Friday"}`);
  const maghrib = maghribNote(days).replace(/\. $/, "");
  if (maghrib) lines.push(maghrib);
  const missing = days.flatMap((day) => COLUMNS.filter((i) => i !== SUNRISE).map((i) => day.jamaat[i] == null));
  if (missing.includes(true)) lines.push(`${missing.includes(false) ? "Some" : "The"} Jama’ah times haven’t been added yet`);
  return lines;
}

/** Lines of about this many letters fit beside the notes. */
const LETTERS = 46;

/** The sheet, or nothing for a month without times. */
export function paper(table: Timetable, month: number, site: Site, host: string): string {
  const days = daysIn(table, month);
  if (!days.length) return "";
  const { title, note } = monthHead(table, month, site.hijriShift), [name, year] = title.split(" ") as [string, string];
  const left = notes(table, days);
  const right = [site.address, [site.phone, site.email].filter(Boolean).join("   "), host].filter(Boolean);
  const lines = Math.max(left.length, right.reduce((sum, text) => sum + Math.ceil(text.length / LETTERS), 0));

  const foot = FOOT_EDGES + lines * FOOT_LINE;
  const rest = HIGH - HEADING - foot - days.filter(isJumuah).length * FRIDAY - (days.some((day, n) => n > 0 && clocks(day)) ? CLOCKS : 0);
  const row = Math.min(TALLEST, (rest - PICTURE) / days.length), head = rest - row * days.length;
  return `<div class="sheet${row > 9 ? " p-few" : ""}" style="--row:${row.toFixed(3)}mm;--fri:${(row + FRIDAY).toFixed(3)}mm">
<div class="p-head" style="height:${head.toFixed(2)}mm">${picture(days, head, title.length > 11)}
<p class="p-month"><b>${name}</b> ${year}</p><p class="p-hijri">${note.replace(" and ", " and<br>")}</p>
<p class="p-name">${escape(site.name)}<img src="/logo.svg" alt=""></p></div>
${times(table, days, site.hijriShift)}
<div class="p-foot"><p>${left.join("<br>")}</p><p>${right.map(escape).join("<br>")}</p></div></div>`;
}
