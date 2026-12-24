/** Ramadan as a calendar for the wall: the same sheet as a month's, under the moons of its days. */

import type { Day, Timetable } from "../shared/day.ts";
import { FAST } from "../shared/month.ts";
import { litMoon } from "../shared/moon.ts";
import { eidText, isNewIn, ramadanHead, ramadanNotes, type Ramadan } from "../shared/ramadan.ts";
import type { Site } from "../shared/site.ts";
import { DAY_MS, formatDay } from "../shared/times.ts";
import { FRIDAY, goldNote, HEADING, isJumuah, jumuahNote, sheet, sheetCells, sheetTable, span, WIDE } from "./paper.ts";
import { town } from "./town.ts";

const FAJR = 0, MAGHRIB = 4;

/** The line about Eid, and what "Suhoor ends" takes more than "Begins" because it stands on two lines. */
const EID = 8, TWO_LINES = 3.4;

/** The widths of the columns, as in paper.ts. The two that a fast begins and ends with are wider. */
const COLS = [13.4, 25.8, 13.4, 13.4, 1.2, 13.2, 1.2, 12.4, 13.4, 2, 11.2, 13.2, 2, 13.4, 13.4, 2, 11.2, 13.2];

/** How long the fasts are, in a few words. */
function lengths(days: Day[]): string {
  const long = days.map((day) => day.begins[MAGHRIB]! - day.begins[FAJR]!), first = long[0]!, last = long[long.length - 1]!;
  if (first === last) return `Every fast is ${span(first)} long`;
  return `The fasts ${last > first ? "grow" : "shorten"} from ${span(first)} to ${span(last)}`;
}

function picture(start: number, words: string, head: number): string {
  const ground = head - 10.6, scale = 0.086, left = WIDE / 2 - 1109 * scale;
  let moons = "";
  for (let n = 1; n <= 30; n++) {
    const x = WIDE / 2 + (n - 15.5) * 6, y = ground - 17 + 9 * ((n - 15.5) / 14.5) ** 2;
    moons += `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})"><circle r="2.1"/><path d="${litMoon(start + (n - 1) * DAY_MS, 2.1)}"/></g>`;
  }
  const streets = [-2297, 0, 2297].map((dx) => `<use href="#p-town" x="${dx}"/>`).join("");
  return `<svg class="p-sky" aria-hidden="true" viewBox="0 0 ${WIDE} ${head.toFixed(2)}" style="height:${head.toFixed(2)}mm"><defs><g id="p-town">${town()}</g></defs>
<g class="p-moons">${moons}</g>
<g transform="translate(${left.toFixed(2)} ${(ground - 160 * scale).toFixed(2)}) scale(${scale})">${streets}</g>
<rect class="p-ground" y="${(ground - 0.1).toFixed(2)}" width="${WIDE}" height="${(head - ground + 0.1).toFixed(2)}"/>
<text class="p-white p-light" style="font-size:3.6px" x="${WIDE / 2}" y="${((ground + head) / 2 + 1.2).toFixed(2)}" text-anchor="middle">${words}</text></svg>`;
}

export function ramadanPaper(table: Timetable, ramadan: Ramadan, today: number, site: Site, host: string): string {
  const { fasts } = ramadan, days = fasts.map(({ day }) => day), sure = fasts.filter(({ n }) => n < 30).map(({ day }) => day);
  const rows = fasts.map(({ n, day }, at) => {
    const month = at === 0 || new Date(day.ms).getUTCDate() === 1;
    return `<tr${isJumuah(day) ? ' class="p-fri"' : ""}><td class="p-n"><b>${n}</b></td>` +
      `<td class="p-d"><i>${formatDay(day.ms, { weekday: "short" })}</i><span>${new Date(day.ms).getUTCDate()}</span>${n === 30 ? "<em>or Eid</em>" : month ? `<em>${formatDay(day.ms, { month: "short" })}</em>` : ""}</td>` +
      `${sheetCells(days, at, (i) => isNewIn(table, ramadan, day, i), true)}</tr>`;
  }).join("");
  const eid = `<tr class="p-eid"><td colspan="${COLS.length}"><b>Eid al-Fitr</b> is on ${eidText(ramadan, today)}</td></tr>`;
  const { title, note } = ramadanHead(ramadan, today);
  return sheet({
    site, host, title: title.split(" ") as [string, string], under: note, kind: "p-ramadan",
    rows: fasts.length, besides: HEADING + TWO_LINES + EID + days.filter(isJumuah).length * FRIDAY,
    table: sheetTable(COLS, (i) => FAST[i]?.replace(" ", "<br>") ?? "Begins", rows + eid, ["Ramadan", "Date"]),
    notes: [goldNote(sure, (day, i) => isNewIn(table, ramadan, day, i)), jumuahNote(table, sure), ...ramadanNotes(ramadan).split(/\. ?/)].filter(Boolean),
    picture: (head) => picture(ramadan.start, lengths(sure.length ? sure : days), head),
  });
}
