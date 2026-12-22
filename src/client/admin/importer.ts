/** Bringing in a spreadsheet: choose it, see what it would change, then save. */

import { BEGINS, FIELDS, JAMAAT, LABEL, time24, type Field } from "../../shared/times.ts";
import { escape } from "../../shared/html.ts";
import type { Conflict, DateOrder, Meaning } from "../../shared/sheet.ts";
import { $ } from "../dom.ts";
import { saveDays } from "./api.ts";
import { changesTables, type Shown } from "./changes-table.ts";
import { groupProblems } from "./edits.ts";
import { edits, showMonthOf } from "./hand.ts";
import { busy, fail, guard, note } from "./notes.ts";
import { answer, MOST_DAYS, openSheet, outcome, toSend, unanswered, type Clash, type OpenSheet, type Outcome, type Settled } from "./reading.ts";
import { count, dateOf, days, list, savedDays, span, today, where } from "./say.ts";
import { catchUp, holds, keep, load, onLoad, saveAndLoad, store } from "./store.ts";

/** The import being looked at, or null when no file is open. */
let sheets: OpenSheet[] | null = null;
/** What it comes to, once every question has been answered. */
let result: Outcome | null = null;
let clashes: Clash[] = [];
/** Which sheet to go by where they disagree, by the key of the clash. */
let right = new Map<string, string>();
let shown: Shown = { changed: false, added: false };
/** Files that could not be opened, beside others that could. */
let refused: string[] = [];
/** What is said under the button is about what was just saved, and stays when everything is read again for it. */
let fresh = false;

export function startImport(): void {
  $("import").innerHTML = `<div class="drop" id="drop"><div><h2 id="import-title">Import a timetable</h2>
<p>Excel or CSV. You’ll see what changes before anything is saved. A blank cell leaves a saved time as it is.</p></div>
<div class="choose"><label class="button first" for="file">Choose a file</label><span class="can-drop">or drop it here</span></div><input type="file" id="file" class="vh" multiple accept=".xlsx,.xlsm,.csv,.tsv,.txt,.xls,.ods,.numbers"></div>
<p id="import-note" class="note" hidden></p>
<p class="downloads"><button type="button" class="link" id="download">Download the current times</button><button type="button" class="link" id="blank">Download a blank template</button></p>`;

  $<HTMLInputElement>("file").addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement, files = [...(input.files ?? [])];
    // Emptied so that the same file can be chosen again after it has been put right.
    input.value = "";
    if (files.length) void open(files);
  });
  acceptDrops();
  $("download").addEventListener("click", (e) => void download(e.target as HTMLButtonElement, false));
  $("blank").addEventListener("click", (e) => void download(e.target as HTMLButtonElement, true));
  $("review").addEventListener("click", onClick);
  $("review").addEventListener("change", onChange);
  guard(() => sheets !== null && (!result || result.plan.rows.length > 0));
  onLoad(() => {
    if (!fresh) note($("import-note"), "");
    fresh = false;
  });
}

export function showImport(): void {
  if (sheets) return;
  $("import").scrollIntoView({ block: "start" });
  $("file").focus({ preventScroll: true });
}

/** A file dropped beside the area would otherwise replace the page and lose everything on it. */
function acceptDrops(): void {
  const place = $("drop"), here = (): boolean => !$("times").hidden && !sheets;
  addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = here() ? "copy" : "none";
    place.classList.toggle("over", here());
  });
  addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) place.classList.remove("over");
  });
  addEventListener("drop", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    place.classList.remove("over");
    if (here() && e.dataTransfer.files.length) void open([...e.dataTransfer.files]);
  });
}

async function open(files: File[]): Promise<void> {
  const place = $("import-note");
  note(place, `Reading ${files.length === 1 ? files[0]!.name : count(files.length, "file")}`);
  refused = [];
  const opened: OpenSheet[] = [];
  try {
    // This page may have been open for days, and the file is compared with what is saved now.
    await load(true);
    const { openFile, FileProblem } = await import("./files.ts");
    for (const file of files) {
      try {
        const found = (await openFile(file)).map((input) => openSheet(file.name, input));
        const why = nothingIn(found);
        if (why) refused.push(`${file.name}: ${why}`);
        else opened.push(...found);
      } catch (error) {
        if (!(error instanceof FileProblem)) throw error;
        refused.push(`${file.name}: ${error.message}`);
      }
    }
  } catch (error) {
    return fail(place, error);
  }
  if (!opened.length) return note(place, refused.join("\n"), "wrong");
  note(place, "");
  sheets = opened;
  right = new Map();
  shown = { changed: false, added: false };
  $("desk").hidden = true;
  $("review").hidden = false;
  document.body.classList.add("reviewing");
  draw();
  scrollTo(0, 0);
  $("review-title").focus({ preventScroll: true });
}

/** Why a file is of no use, or null when it has something to show. */
function nothingIn(found: OpenSheet[]): string | null {
  if (!found.some((s) => s.input.rows.some((r) => r.some((cell) => cell != null && cell !== "")))) return "This file is empty.";
  if (!found.some((s) => s.reading.readable)) return "No prayer times were found. The file needs a column of dates and a column for each prayer, with a heading over each one. The blank template shows how.";
  return found.some((s) => s.reading.patches.length || s.reading.problems.length || unanswered(s)) ? null : "There are headings in this file but no times under them.";
}

function close(): void {
  sheets = result = null;
  clashes = [];
  $("review").hidden = true;
  $("review").innerHTML = "";
  $("desk").hidden = false;
  document.body.classList.remove("reviewing");
  scrollTo(0, 0);
}

/* ---------- the review ---------- */

function draw(): void {
  const all = sheets!, found = all.some(unanswered) ? null : outcome(all, store.days, right);
  clashes = found?.clashes ?? [];
  result = clashes.some((c) => !c.right) ? null : found;
  const files = [...new Set(all.map((s) => s.file))];
  $("review").innerHTML = `<h2 id="review-title" tabindex="-1">Check before you save</h2>
<p class="lead">${summary(files)}</p>
${refused.map((text) => `<p class="note wrong">${escape(text)}</p>`).join("")}
${questions()}
${result ? toCheck(result) : ""}
<section class="sheets"><h3>What was read</h3>${files.map((f) => sheetList(f, files.length > 1)).join("")}</section>
${result ? changesTables(result.plan, store.days, shown) : ""}
<div class="dock"><div class="dock-line">${saveLine()}</div><p id="review-note" class="note" hidden></p></div>`;
}

/** Draws again after an answer, with the focus where it was. */
function redraw(): void {
  const id = document.activeElement?.id;
  draw();
  if (id) document.getElementById(id)?.focus({ preventScroll: true });
}

function summary(files: string[]): string {
  const names = list(files.map((f) => `<b>${escape(f)}</b>`)), have = files.length === 1 ? "has" : "have";
  if (!result) return `${names} ${files.length === 1 ? "is" : "are"} open. Answer this first, then you’ll see what changes.`;
  const { patches, plan } = result, dates = patches.map((p) => p.date);
  if (!dates.length) return `${names} ${have} no times that can be used.`;
  const { added, changed, same } = plan, unusable = dates.length - added.length - changed.length - same.length;
  const whole = (n: number): boolean => n === dates.length && n > 1;
  const parts = whole(added.length) ? ["All of them are new"] : whole(changed.length) ? ["All of them change"] : whole(same.length) ? ["All of them stay the same"] : [
    added.length ? count(added.length, "day is new", "days are new") : "",
    changed.length ? count(changed.length, "day changes", "days change") : "",
    same.length ? count(same.length, "day stays the same", "days stay the same") : "",
    unusable ? count(unusable, "day is incomplete", "days are incomplete") : "",
  ].filter(Boolean);
  return `${names} ${have} times for ${count(dates.length, "day")}, ${days(dates)}.${parts.length ? ` ${list(parts)}.` : ""}`;
}

function questions(): string {
  const out: string[] = [], several = sheets!.length > 1;
  const radio = (i: number, ask: string, value: string, text: string, on: boolean): string =>
    `<label class="choice"><input type="radio" id="ask-${i}-${ask}-${value}" name="ask-${i}-${ask}" data-sheet="${i}" data-ask="${ask}" value="${value}"${on ? " checked" : ""}> <span>${text}</span></label>`;
  const field = (question: string, help: string, choices: string): void => void out.push(`<fieldset class="question"><legend>${question}</legend>${help ? `<p>${help}</p>` : ""}<div class="choices">${choices}</div></fieldset>`);
  const orderAsked = new Set<string>();
  sheets!.forEach((s, i) => {
    if (!s.use) return;
    const where = several ? ` in “${escape(s.reading.name)}”` : "", { meaning, dateOrder, year } = s.options;
    if (s.asks.order && !orderAsked.has(s.file)) {
      orderAsked.add(s.file);
      field(`Which day is ${s.asks.order.written}?`, "The dates in this file could be read either way.", radio(i, "order", "dmy", dateOf(s.asks.order.dmy), dateOrder === "dmy") + radio(i, "order", "mdy", dateOf(s.asks.order.mdy), dateOrder === "mdy"));
    }
    if (s.asks.year) {
      const now = Number(today().slice(0, 4));
      field(`Which year are the dates${where} in?`, "The dates in this file have no year.", [...new Set([s.likelyYear ?? now, now, now + 1, now + 2])].sort().map((y) => radio(i, "year", String(y), String(y), (year ?? s.likelyYear) === y)).join(""));
    }
    if (s.asks.meaning) {
      field(`Are the times${where} beginning times or Jama’ah times?`, example(s),
        radio(i, "meaning", "begins", "Beginning times", meaning === "begins") + radio(i, "meaning", "jamaat", "Jama’ah times", meaning === "jamaat"));
    }
  });
  clashes.forEach((c, i) => {
    const lines = alike(c.conflicts, disagreement);
    field("Where the sheets disagree, which one is right?", `${lines.slice(0, 3).join("<br>")}${lines.length > 3 ? `<br>and ${count(lines.length - 3, "more difference")}` : ""}`,
      c.choices.map((some, n) => `<label class="choice"><input type="radio" id="right-${i}-${n}" name="right-${i}" data-clash="${i}" value="${escape(some[0]!)}"${c.right && some.includes(c.right) ? " checked" : ""}> <span>${quoted(some)}</span></label>`).join(""));
  });
  return out.join("");
}

/** A few times from the sheet, to help tell what they are. */
function example(s: OpenSheet): string {
  const first = s.reading.patches[0];
  if (!first) return "";
  const plain = s.reading.columns.filter((c) => c.field !== "jumuah" && first[c.field] !== undefined).slice(0, 5);
  return `It has ${list(plain.map((c) => `${LABEL[c.field].replace(" Jama’ah", "")} at ${time24(first[c.field]!)}`))} on ${dateOf(first.date)}.`;
}

function sheetList(file: string, titled: boolean): string {
  const items = sheets!.map((s, i) => ({ s, i })).filter(({ s }) => s.file === file), several = sheets!.length > 1;
  return `${titled ? `<h4>${escape(file)}</h4>` : ""}<ul>${items.map(({ s, i }) => {
    const { reading: r } = s, name = `<b>${escape(r.name)}</b>`;
    if (!r.readable) return `<li class="left-out"><p>${name}</p><p>No dates and prayer times here, so it is left out.</p></li>`;
    const dates = r.patches.map((p) => p.date).sort();
    const about = `${name}<br>${unanswered(s) ? "Waiting for your answer above" : dates.length ? `${count(dates.length, "day")}, ${span(dates[0]!, dates.at(-1)!)}` : "No days"}`;
    const names = (fields: readonly Field[]): string => list(fields.filter((f) => r.columns.some((c) => c.field === f)).map((f) => LABEL[f].replace(" Jama’ah", "")));
    const begins = names(BEGINS), jamaat = names([...JAMAAT, "jumuah"]);
    const read = s.asks.meaning && !s.options.meaning ? `<p>Times for ${names(FIELDS)}.</p>`
      : (begins && `<p>Beginning times: ${begins}.</p>`) + (jamaat && `<p>Jama’ah times: ${jamaat}.</p>`);
    const columns = r.columns.map((c) => `<li>“${escape(c.heading)}” is ${LABEL[c.field]}${c.field === "sunrise" || c.field === "jumuah" || c.field.endsWith("_jamaat") ? "" : " begins"}</li>`).join("");
    return `<li>${several ? `<label class="choice"><input type="checkbox" id="use-${i}" data-use="${i}"${s.use ? " checked" : ""}> <span>${about}</span></label>` : `<p>${about}</p>`}
<div>${read}</div>
<details><summary>Which column is which</summary><ul>${columns}</ul>${r.ignored.length ? `<p>Not used: ${list(r.ignored.map((h) => `“${escape(h)}”`))}.</p>` : ""}</details></li>`;
  }).join("")}</ul>`;
}

const SHOW = 8;

function long(items: string[], what: string): string {
  const li = (part: string[]): string => `<ul>${part.join("")}</ul>`;
  return items.length <= SHOW + 2 ? li(items) : `${li(items.slice(0, SHOW))}<details><summary>Show the other ${items.length - SHOW} ${what}</summary>${li(items.slice(SHOW))}</details>`;
}

/** The new days that are over already, when they are most of them: a sign of dates with last year's number. */
function pastDays({ plan }: Outcome): string[] {
  const now = today(), past = plan.added.filter((d) => d < now);
  return past.length * 2 > plan.added.length ? past : [];
}

/** Everything worth a look before saving, the things that stop a save first. */
function toCheck(all: Outcome): string {
  const { plan, conflicts } = all, past = pastDays(all);
  const groups = groupProblems(plan.problems), several = sheets!.length > 1;
  const line = (stop: boolean, text: string): string => `<li class="${stop ? "stop" : "look"}"><b>${stop ? "Put right" : "Check"}:</b> ${text}</li>`;
  const problems = groups.map((g) => line(g.level === "error", `${escape(g.text)} ${where(g.dates)}`));
  if (past.length) problems.push(line(false, `Most of the new days are over already ${where(past)}. If they are meant for another year, put that right in the file and choose it again`));
  if (plan.rows.length > MOST_DAYS) problems.unshift(line(true, `This changes ${count(plan.rows.length, "day")}, and ${MOST_DAYS.toLocaleString("en-GB")} can be saved at once. Split the file by year, or leave a sheet out`));
  const cells = sheets!.filter((s) => s.use).flatMap((s) => s.reading.problems.map((p) =>
    `<li class="look"><b>${several ? `${escape(s.reading.name)}${p.cell ? `, cell ${p.cell}` : ""}` : p.cell ? `Cell ${p.cell}` : "This sheet"}:</b> ${escape(p.text)}</li>`));
  const settled = alike(conflicts, (c) => `${disagreement(c)} ${time24(c.used)} is used.`).map((text) => `<li class="look">${text}</li>`);
  if (!problems.length && !cells.length && !settled.length) return "";
  return `<section class="check"><h3>Things to check</h3>${problems.length ? long(problems, "things") : ""}
${cells.length ? `<h4>Cells that couldn’t be read or need a look</h4><p>A cell that can’t be read is skipped, so a time that is saved already stays as it is.</p>${long(cells, "cells")}` : ""}
${settled.length ? `<h4>Sheets that disagree</h4><p>Only one sheet has a time that differs from the saved one, so that is taken as the correction. If that is wrong, untick the sheet that shouldn’t count.</p>${long(settled, "times")}` : ""}</section>`;
}

const quoted = (names: readonly string[]): string => list(names.map((name) => `“${escape(name)}”`));

/** "22:50 on “Iqamah” and 23:00 on “Athan”." */
function disagreement({ says }: Conflict): string {
  const times = [...new Set(says.map((s) => s.minutes))];
  return `${list(times.map((m) => `${time24(m)} on ${quoted(says.filter((s) => s.minutes === m).map((s) => s.sheet))}`))}.`;
}

/** One line for each different thing to say, with all the days that it is about. */
function alike<T extends Conflict>(conflicts: readonly T[], say: (c: T) => string): string[] {
  const groups = new Map<string, T[]>();
  for (const c of conflicts) groups.set(c.field + say(c), [...(groups.get(c.field + say(c)) ?? []), c]);
  return [...groups.values()].map((some) => `<b>${LABEL[some[0]!.field]}</b> ${where(some.map((c) => c.date))}: ${say(some[0]!)}`);
}

/** The buttons, and why saving has to wait if it does. */
function saveLine(): string {
  const line = (say: string, button = "", leave = "Don’t import"): string =>
    `<p class="dock-say">${say}</p><div class="actions">${button}<button type="button" class="button" data-do="again">Choose another file</button><button type="button" class="button" data-do="close">${leave}</button></div>`;
  const off = (words: string): string => `<button type="button" class="button first" disabled>${words}</button>`;
  if (!result) return line("Answer the question above first.", off("Save"));
  const { plan, conflicts, patches } = result, n = plan.rows.length;
  const look = plan.problems.length + conflicts.length + pastDays(result).length + sheets!.filter((s) => s.use).reduce((sum, s) => sum + s.reading.problems.length, 0);
  if (!patches.length) return line(sheets!.some((s) => s.use) ? "There is nothing in this file to save." : "Tick a sheet to use its times.");
  if (plan.problems.some((p) => p.level === "error") || n > MOST_DAYS) return line("Some times can’t be right, so this can’t be saved yet. Put them right in the file, then choose it again.", off(`Save ${count(n, "day")}`));
  if (!n) return line(look ? "The times that were read are in place already, so there is nothing to save. Look at the things to check above." : "Every time in this file is already in place, so there is nothing to save.", "", "Back to the times");
  const kept = edits.size ? ` Your ${count(edits.size, "change")} by hand ${edits.size === 1 ? "is" : "are"} kept for afterwards.` : "";
  return line((look ? "There are things to check above. Save only if they are meant to be so." : "Nothing is saved yet.") + kept,
    `<button type="button" class="button first" id="save-import" data-do="save">Save ${count(n, "day")}${look ? " as they are" : ""}</button>`);
}

/* ---------- answering ---------- */

function onChange(event: Event): void {
  const input = event.target as HTMLInputElement, i = Number(input.dataset.sheet ?? input.dataset.use);
  if (input.dataset.clash) {
    right.set(clashes[Number(input.dataset.clash)]!.key, input.value);
    return redraw();
  }
  const sheet = sheets?.[i];
  if (!sheet) return;
  if (input.dataset.use) sheet.use = input.checked;
  if (input.dataset.ask === "meaning") answer(sheet, { meaning: input.value as Meaning });
  if (input.dataset.ask === "year") answer(sheet, { year: Number(input.value) });
  // One file writes its dates one way, so its other sheets take the same answer.
  if (input.dataset.ask === "order") for (const s of sheets!) if (s.file === sheet.file && s.asks.order) answer(s, { dateOrder: input.value as DateOrder });
  redraw();
}

function onClick(event: Event): void {
  const button = (event.target as Element).closest<HTMLButtonElement>("button");
  if (button?.dataset.do === "close" || button?.dataset.do === "again") {
    const again = button.dataset.do === "again";
    close();
    void catchUp();
    document.querySelector<HTMLElement>("label[for=file]")!.scrollIntoView({ block: "nearest" });
    $("file").focus({ preventScroll: true });
    if (again) $("file").click();
  }
  if (button?.dataset.do === "save") void save(button);
  if (button?.dataset.all) {
    shown = { ...shown, [button.dataset.all]: true };
    redraw();
  }
}

async function save(button: HTMLButtonElement): Promise<void> {
  const files = [...new Set(sheets!.filter((s) => s.use).map((s) => s.file))], patches = toSend(result!, store.days);
  try {
    await busy(button, "Saving", () => saveAndLoad({
      send: () => saveDays(`Imported ${list(files)}`, patches),
      isSaved: () => holds(patches),
      settled(done) {
        keep(patches);
        close();
        showMonthOf(patches.map((p) => p.date));
        note($("import-note"), `${savedDays(done)} If that wasn’t right, undo it under Latest changes.`);
        $("import-note").scrollIntoView({ block: "nearest" });
        fresh = done !== undefined;
      },
    }));
  } catch (error) {
    if (!sheets) return fail($("import-note"), error);
    // What is saved may have changed, and with it what this file would change.
    draw();
    fail($("review-note"), error);
  }
}

/* ---------- downloads ---------- */

async function download(button: HTMLButtonElement, blank: boolean): Promise<void> {
  const rows = blank ? [] : [...store.days.values()];
  if (!blank && !rows.length) return note($("import-note"), "There are no times to download yet. The blank template shows how to lay them out.", "wrong");
  const name = blank ? "Prayer times template.xlsx" : `Prayer times ${span(rows[0]!.date, rows.at(-1)!.date)}.xlsx`;
  try {
    await busy(button, "Making the file", async () => (await import("./files.ts")).saveWorkbook(rows, name));
    note($("import-note"), "");
  } catch (error) {
    fail($("import-note"), error);
  }
}
