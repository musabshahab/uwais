/** One month of the timetable, each row coloured by the sky at that day's prayers. */

import { COLUMNS, type Timetable } from "./day.ts";
import { hijri } from "./hijri.ts";
import { hex, luminance, mix, rgb, skyAt } from "./sky.ts";
import { sunOf } from "./sun.ts";
import { DAY_MS, formatDay, time12, toDate, toMs } from "./times.ts";

/** A month is its first day. */
export const monthOf = (ms: number): number => toMs(toDate(ms).slice(0, 7) + "-01");
export const monthKey = (ms: number): string => toDate(ms).slice(0, 7);
export const addMonths = (ms: number, n: number): number => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
};

/** The month asked for, kept inside the timetable, or this month when nothing usable was asked. */
export function pickMonth(table: Timetable, asked: string | null, today: number): number {
  const want = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? toMs(asked + "-01") : monthOf(today);
  if (table.empty) return monthOf(today);
  return Math.min(monthOf(table.last), Math.max(monthOf(table.first), want));
}

const HEADINGS = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];
/** Which of the five sky colours stands for each column, and how far from the prayer to take it. */
const BAND = [1, 3, 1, 3, 3, 1];
const SHIFT = [12, 0, 0, 0, 8, -10];
const DARK = hex("#060a1c");

const daylight = (m: number): string => `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`;

export function monthHead(table: Timetable, month: number, shift: number): { title: string; note: string } {
  const days = daysIn(table, month);
  const title = formatDay(month, { month: "long", year: "numeric" });
  if (!days.length) return { title, note: "There are no times for this month yet." };
  const a = days[0]!, z = days[days.length - 1]!, h1 = hijri(a.ms, shift), h2 = hijri(z.ms, shift);
  const months = h1.month === h2.month ? h1.month : `${h1.month} and ${h2.month}`;
  const from = daylight(sunOf(a).light), to = daylight(sunOf(z).light);
  return { title, note: `${months} ${h2.year}. ${from === to ? `Daylight lasts ${to}.` : `Daylight goes from ${from} to ${to}.`}` };
}

function daysIn(table: Timetable, month: number) {
  const out = [];
  for (let ms = month; ms < addMonths(month, 1); ms += DAY_MS) {
    const day = table.day(ms);
    if (day.known) out.push(day);
  }
  return out;
}

export function monthTable(table: Timetable, month: number, today: number, shift: number): string {
  const head = `<div role="row" class="top"><span role="columnheader">Date</span>${HEADINGS.map((name, i) =>
    `<span role="columnheader" class="c">${name}<small>${i === 1 ? "&nbsp;" : "begins, Jama’ah"}</small></span>`).join("")}</div>`;

  return head + daysIn(table, month).map((day) => {
    const h = hijri(day.ms, shift), jumuah = day.names[2] === "Jumu’ah", isToday = day.ms === today;
    const bands = COLUMNS.map((i) => skyAt(day, day.at[i]! + SHIFT[i]!)[BAND[i]!]!);
    const wide = bands.map((c, i) => stop(rgb(c), 26.4 + i * 12.58, 50)).join(",");
    const narrow = bands.map((c, i) => stop(rgb(c), ((i + 0.5) / 6) * 100, 21)).join(",");
    const style = `--g:linear-gradient(90deg,${rgb(DARK)} 0,${rgb(mix(bands[0]!, DARK, 0.45))} 15%,${wide},${rgb(mix(bands[5]!, DARK, 0.4))} 100%);--p:linear-gradient(90deg,${narrow})`;
    const label = `${isToday ? '<span class="is-today">Today, </span>' : ""}${h.day} ${h.short}${jumuah ? ", Jumu’ah" : ""}`;
    const cells = COLUMNS.map((i) => {
      const begins = day.begins[i]!, jamaat = day.jamaat[i];
      const said = `${day.names[i]}${i === 1 ? "" : i === 2 && jumuah ? ": Dhuhr begins" : " begins"} ${time12(begins, true)}${jamaat == null ? "" : `, ${i === 2 && jumuah ? "Jumu’ah" : "Jama’ah"} ${time12(jamaat, true)}`}`;
      return `<span role="cell" class="c" aria-label="${said}" style="color:${luminance(bands[i]!) > 0.19 ? "#0a1026" : "#fff"}"><i>${time12(begins)}</i>${jamaat == null ? "" : `<b>${time12(jamaat)}</b>`}</span>`;
    }).join("");
    return `<div role="row" class="day-row${isToday ? " now" : ""}${jumuah ? " fr" : ""}"${isToday ? ' id="today-row"' : ""} style="${style}">
<span role="rowheader"><a class="d" href="/${isToday ? "" : `?date=${toDate(day.ms)}`}">${formatDay(day.ms, { weekday: "short" })} ${new Date(day.ms).getUTCDate()}<small>${label}</small></a></span>${cells}</div>`;
  }).join("");
}

/** A flat band of colour around a point, so that the figures on it always have an even background. */
const stop = (colour: string, at: number, half: number): string => `${colour} calc(${at.toFixed(1)}% - ${half}px) calc(${at.toFixed(1)}% + ${half}px)`;
