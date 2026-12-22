/** The time boxes: a whole month where there is room, one day at a time on a phone. */

import type { Problem } from "../../shared/check.ts";
import { escape } from "../../shared/html.ts";
import { BEGINS, JAMAAT, LABEL, addDays, formatDay, isFriday, time24, toMs, type Field, type Minutes } from "../../shared/times.ts";
import type { Edits } from "./edits.ts";
import { count, dayOf, list, today } from "./say.ts";

const SECOND = [...JAMAAT, "jumuah"] as const;
const isJamaat = (f: Field): boolean => (SECOND as readonly Field[]).includes(f);
const short = (f: Field): string => LABEL[f].replace(" Jama’ah", "");

/** A time as its box shows it. */
export const boxText = (m: Minutes | null): string => (m == null ? "" : time24(m));

export const boxId = (date: string, field: Field): string => `box-${date}-${field}`;

export function daysOf(month: string): string[] {
  const out: string[] = [];
  for (let date = month + "-01"; date.startsWith(month); date = addDays(date, 1)) out.push(date);
  return out;
}

/** `key` is what the Enter key of a phone's keyboard says. */
function box(date: string, field: Field, key: "next" | "done"): string {
  const what = field === "sunrise" || isJamaat(field) ? LABEL[field] : `${LABEL[field]} begins`;
  return `<input type="text" inputmode="numeric" enterkeyhint="${key}" class="box${isJamaat(field) ? " jamaat" : ""}" id="${boxId(date, field)}" data-date="${date}" data-field="${field}" autocomplete="off" spellcheck="false" maxlength="10" aria-label="${what}, ${dayOf(date)}">`;
}

const noteLine = (date: string, fields: readonly Field[]): string => `<div class="box-notes" id="notes-${date}-${fields[0]!}" data-date="${date}" data-fields="${fields.join(" ")}" hidden></div>`;

/* ---------- a month ---------- */

/** The days of this month that are over. They are folded away, because corrections are nearly always for days to come. */
export function daysOver(month: string): string[] {
  const now = today();
  return now.startsWith(month) ? daysOf(month).filter((d) => d < now) : [];
}

export function monthTable(month: string, showOver: boolean): string {
  const now = today(), over = showOver ? [] : daysOver(month);
  const heads = (fields: readonly Field[]): string => fields.map((f) => `<th scope="col" class="h-${f.replace("_jamaat", "")}">${short(f)}</th>`).join("");
  const rows = daysOf(month).slice(over.length).map((date) => {
    const friday = isFriday(toMs(date)), isToday = date === now;
    const cells = (fields: readonly Field[]): string => fields.map((f) => `<td>${f === "jumuah" && !friday ? "" : box(date, f, "next")}</td>`).join("");
    return `<tr class="${friday ? "friday" : ""}${isToday ? " today" : ""}"><th scope="row"><span>${formatDay(toMs(date), { weekday: "short" })} <b>${Number(date.slice(8))}</b></span>${isToday ? "<small>Today</small>" : ""}</th>${cells(BEGINS)}<td></td>${cells(SECOND)}</tr>
<tr class="notes-row"><td colspan="14">${noteLine(date, [...BEGINS, ...SECOND])}</td></tr>`;
  }).join("");
  return `<table class="grid"><colgroup><col class="c-day"><col span="6"><col class="c-space"><col span="5"><col class="c-last"></colgroup>
<thead><tr class="groups"><td></td><th scope="colgroup" colspan="6">Begins</th><td></td><th scope="colgroup" colspan="6">Jama’ah</th></tr><tr class="heads"><th scope="col">Day</th>${heads(BEGINS)}<td></td>${heads(SECOND)}</tr></thead>
<tbody>${rows}</tbody></table>`;
}

/* ---------- a day ---------- */

export function dayForm(month: string, date: string): string {
  const now = today(), friday = isFriday(toMs(date));
  const strip = daysOf(month).map((d) =>
    `<button type="button" data-day="${d}" class="${isFriday(toMs(d)) ? "friday" : ""}"${d === date ? ' aria-current="date"' : ""}><small>${formatDay(toMs(d), { weekday: "short" })}</small>${Number(d.slice(8))}<i></i></button>`).join("");
  const line = (name: string, begins: Field | null, jamaat: Field | null): string => {
    const fields = [begins, jamaat].filter((f): f is Field => f !== null);
    return `<div class="line"><span class="line-name">${name}</span><span>${begins ? box(date, begins, "done") : ""}</span><span>${jamaat ? box(date, jamaat, "done") : ""}</span></div>${noteLine(date, fields)}`;
  };
  return `<div class="day-strip" role="group" aria-label="Days">${strip}</div>
<div class="one-day">
<div class="one-day-head"><h3>${formatDay(toMs(date), { weekday: "short" })} ${formatDay(toMs(date), { day: "numeric", month: "long" })}${date === now ? "<small>Today</small>" : ""}</h3><div class="steps"><button type="button" class="button" data-day="${addDays(date, -1)}" aria-label="The day before">Before</button><button type="button" class="button" data-day="${addDays(date, 1)}" aria-label="The day after">After</button></div></div>
<div class="line heads" aria-hidden="true"><span></span><span>Begins</span><span>Jama’ah</span></div>
${line("Fajr", "fajr", "fajr_jamaat")}${line("Sunrise", "sunrise", null)}${line("Dhuhr", "dhuhr", "dhuhr_jamaat")}${friday ? line("Jumu’ah", null, "jumuah") : ""}${line("Asr", "asr", "asr_jamaat")}${line("Maghrib", "maghrib", "maghrib_jamaat")}${line("Isha", "isha", "isha_jamaat")}
</div>`;
}

/* ---------- filling the boxes in ---------- */

/** A day that is being typed in needs all six beginnings. Until then the empty boxes are not wrong, only not done. */
export const isMissing = (edits: Edits, p: Problem): boolean => p.level === "error" && edits.now(p.date, p.field) == null;

/** What to say under a day, about the boxes in `fields`. */
function notesFor(edits: Edits, problems: readonly Problem[], date: string, fields: readonly Field[]): string {
  const about = problems.filter((p) => p.date === date && fields.includes(p.field));
  const missing = about.filter((p) => isMissing(edits, p));
  const lines = edits.unreadBoxes.filter((u) => u.date === date && fields.includes(u.field))
    .map((u) => `<p class="stop"><b>Put right:</b> “${escape(u.text)}” isn’t a time. Type it like 19:30.</p>`);
  if (missing.length) lines.push(`<p class="look"><b>Still needed:</b> ${list(missing.map((p) => short(p.field)))}.</p>`);
  for (const p of about) {
    if (!missing.includes(p)) lines.push(`<p class="${p.level === "error" ? "stop" : "look"}"><b>${p.level === "error" ? "Put right" : "Check"}:</b> ${escape(p.text)}.</p>`);
  }
  return lines.join("");
}

/** Brings every box and note in line with the edits. The box being typed in is left alone. */
export function paint(root: HTMLElement, edits: Edits, problems: readonly Problem[], typing: HTMLInputElement | null): void {
  const at = new Map<string, "stop" | "look" | "need">();
  for (const p of problems) if (at.get(p.date + p.field) !== "stop") at.set(p.date + p.field, isMissing(edits, p) ? "need" : p.level === "error" ? "stop" : "look");

  for (const input of root.querySelectorAll<HTMLInputElement>("input.box")) {
    const date = input.dataset.date!, field = input.dataset.field as Field;
    const unread = edits.textIn(date, field), changed = edits.changed(date, field), state = unread != null ? "stop" : at.get(date + field);
    if (input !== typing) input.value = unread ?? boxText(edits.now(date, field));
    input.classList.toggle("changed", changed);
    for (const s of ["stop", "look", "need"]) input.classList.toggle(s, s === state);
    input.setAttribute("aria-invalid", String(state === "stop"));
    const was = edits.was(date, field);
    input.title = changed ? (was == null ? "Added, not saved yet" : `Was ${boxText(was)}, not saved yet`) : "";
  }
  for (const place of root.querySelectorAll<HTMLElement>(".box-notes")) {
    const html = notesFor(edits, problems, place.dataset.date!, place.dataset.fields!.split(" ") as Field[]);
    place.hidden = !html;
    if (place.innerHTML !== html) place.innerHTML = html;
    for (const f of place.dataset.fields!.split(" ")) {
      const input = document.getElementById(boxId(place.dataset.date!, f as Field));
      if (html) input?.setAttribute("aria-describedby", place.id);
      else input?.removeAttribute("aria-describedby");
    }
  }
  const touched = new Set(edits.dates), wrong = new Set(problems.map((p) => p.date));
  for (const button of root.querySelectorAll<HTMLElement>(".day-strip [data-day]")) {
    const date = button.dataset.day!;
    const state = wrong.has(date) ? "to check" : touched.has(date) ? "changed" : edits.has(date) ? "" : "no times yet";
    button.classList.toggle("touched", touched.has(date));
    button.classList.toggle("none", !edits.has(date));
    button.setAttribute("aria-label", dayOf(date) + (state && `, ${state}`));
  }
}

/** The same box on the next or previous day that has one. */
export function neighbour(root: HTMLElement, input: HTMLInputElement, step: 1 | -1): HTMLInputElement | null {
  const column = [...root.querySelectorAll<HTMLInputElement>(`input[data-field="${input.dataset.field!}"]`)];
  return column[column.indexOf(input) + step] ?? null;
}

export const changeCount = (edits: Edits): string => `${count(edits.size, "change")} on ${count(edits.dates.length, "day")}`;
