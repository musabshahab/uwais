/** Changing times by hand: the month, the boxes, the offer to repeat a jamaat time, and the bar that saves. */

import { plan, type Problem } from "../../shared/check.ts";
import { escape } from "../../shared/html.ts";
import { FIELDS, LABEL, addDays, isFriday, isRealDate, toDate, toMs, type DayPatch, type Field, type Minutes } from "../../shared/times.ts";
import { addMonths } from "../../shared/month.ts";
import { $ } from "../dom.ts";
import { saveDays } from "./api.ts";
import { Edits, groupProblems } from "./edits.ts";
import { boxId, boxText, changeCount, dayForm, daysOver, isMissing, monthTable, neighbour, paint } from "./grid.ts";
import { ask, busy, fail, guard, note } from "./notes.ts";
import { count, dateOf, dayOf, days, list, monthOf, savedDays, shortDateOf, shortDayOf, today, where } from "./say.ts";
import { catchUp, holds, keep, onLoad, saveAndLoad, store } from "./store.ts";
import { readTyped } from "./typed.ts";

const wide = matchMedia("(min-width: 744px)");
export const edits = new Edits(() => store.days);

let day = today();
let month = day.slice(0, 7);
let typing: HTMLInputElement | null = null;
let problems: Problem[] = [];
let showOver = false;

/** The jamaat time just changed, which may be wanted on the days after it too. */
interface Offer {
  date: string;
  field: Field;
  value: Minutes;
  /** The last day to use it for. Empty until one is chosen. */
  until: string;
  /** Set once the time has been copied: what those days held before. */
  copied: { date: string; value: Minutes | null }[] | null;
}
let offer: Offer | null = null;

/* ---------- the page ---------- */

export function startHand(): void {
  $("month").innerHTML = `<div class="month-head"><div><h2 id="month-title"></h2><p>Type over a time to change it. 1930, 19.30 and 7:30pm all work. <button type="button" class="link" id="show-over"></button></p></div>
<div class="month-nav"><button type="button" class="button" id="month-before"><span>Previous <i>month</i></span></button><span class="pick"><label for="month-pick" class="vh">Go to a month</label><select id="month-pick"></select></span><button type="button" class="button" id="month-after"><span>Next <i>month</i></span></button></div></div>
<div id="boxes"></div><div id="offer-day" class="offer" hidden></div>`;
  $("dock").innerHTML = `<div id="offer-dock" class="offer" hidden></div><div id="dock-ask" hidden></div>
<div class="dock-line" id="dock-line"><div class="dock-say"><p id="dock-count" class="dock-count"></p><p id="dock-note" class="note" hidden></p><ul id="dock-problems" class="problems"></ul></div>
<div class="actions" id="dock-actions"><button type="button" class="button first" id="save"></button><button type="button" class="button" id="discard">Discard</button></div></div>`;

  const boxes = $("boxes");
  boxes.addEventListener("focusin", (e) => {
    if (e.target instanceof HTMLInputElement) e.target.select();
  });
  // Without this the click that opens a box puts the caret inside the time instead of selecting it.
  boxes.addEventListener("mousedown", (e) => {
    if (e.target instanceof HTMLInputElement && e.target !== document.activeElement) {
      e.preventDefault();
      e.target.focus();
    }
  });
  boxes.addEventListener("input", (e) => {
    typing = e.target as HTMLInputElement;
  });
  boxes.addEventListener("focusout", (e) => {
    if (e.target === typing) commit();
  });
  boxes.addEventListener("keydown", (e) => {
    if (!(e.target instanceof HTMLInputElement)) return;
    // On a phone Enter means done. Another day in the same place would look as if the time hadn't been taken.
    if (e.key === "Enter" && !wide.matches) return e.target.blur();
    const step = e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey) ? 1 : e.key === "ArrowUp" || e.key === "Enter" ? -1 : 0;
    if (step) {
      e.preventDefault();
      move(e.target, step);
    } else if (e.key === "Escape") {
      typing = null;
      e.target.value = edits.textIn(e.target.dataset.date!, e.target.dataset.field as Field) ?? boxText(edits.now(e.target.dataset.date!, e.target.dataset.field as Field));
      e.target.select();
    }
  });
  boxes.addEventListener("click", (e) => {
    const to = (e.target as Element).closest<HTMLElement>("[data-day]")?.dataset.day;
    if (to) showDay(to, `[data-day="${to}"]`);
  });

  $("show-over").addEventListener("click", () => {
    showOver = true;
    render();
    $("boxes").querySelector<HTMLElement>("input.box")?.focus();
  });
  $("month-before").addEventListener("click", () => showMonth(shift(-1)));
  $("month-after").addEventListener("click", () => showMonth(shift(1)));
  $("month-pick").addEventListener("change", (e) => showMonth((e.target as HTMLSelectElement).value));
  wide.addEventListener("change", turned);
  for (const id of ["offer-day", "offer-dock"]) {
    $(id).addEventListener("click", onOfferClick);
    $(id).addEventListener("input", onOfferDate);
  }
  // Pressing Save first takes in the box that was being typed in, and that may turn up something to check.
  // Nobody has seen it yet, so that press doesn't save. The button then says "as they are".
  let seen: Set<string> | null = null;
  const nameOf = (p: Problem): string => p.date + p.text;
  $("save").addEventListener("pointerdown", () => (seen = new Set(problems.map(nameOf))));
  $("save").addEventListener("click", (e) => {
    const surprise = e.detail > 0 && seen !== null && problems.some((p) => !seen!.has(nameOf(p)));
    seen = null;
    if (!surprise) void save();
  });
  $("discard").addEventListener("click", () => void discard());
  $("dock-problems").addEventListener("click", (e) => {
    const go = (e.target as Element).closest<HTMLElement>("[data-go]");
    if (go) goTo(go.dataset.go!, go.dataset.field as Field);
  });
  // What the bar covers is kept in mind when a box is scrolled into view, and the box in use stays clear of it when it grows.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--dock", `${$("dock").hidden ? 0 : $("dock").offsetHeight}px`);
    if (document.activeElement?.matches("input.box")) document.activeElement.scrollIntoView({ block: "nearest" });
  }).observe($("dock"));

  guard(() => edits.size > 0 || typing !== null);
  onLoad(() => {
    edits.settle();
    // A save that nobody could tell about went through after all.
    if (!edits.size && $("dock-note").dataset.for === "failed") say("Saved.", "done", "saved");
    // Someone who has gone on to the next box keeps their place in it, and what they have typed so far.
    if ($("boxes").contains(document.activeElement)) refresh();
    else render();
  });
}

/** A phone turned on its side goes from one day to the whole month, or back. The box in use stays in use. */
function turned(): void {
  const box = document.activeElement, half = typing?.value;
  if (!(box instanceof HTMLInputElement && box.dataset.date)) return render();
  const date = box.dataset.date, field = box.dataset.field as Field;
  day = date;
  if (daysOver(month).includes(date)) showOver = true;
  render();
  const same = document.getElementById(boxId(date, field)) as HTMLInputElement;
  same.focus();
  if (half !== undefined) {
    same.value = half;
    typing = same;
  }
}

const shift = (n: number): string => toDate(addMonths(toMs(month + "-01"), n)).slice(0, 7);

function showMonth(to: string): void {
  month = to;
  const now = today();
  day = now.startsWith(month) ? now : month + "-01";
  render();
}

function showDay(to: string, focus?: string): void {
  day = to;
  month = to.slice(0, 7);
  render();
  if (focus) $("boxes").querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
}

/** Opens the box a problem is about. */
export function goTo(date: string, field: Field): void {
  if (daysOver(date.slice(0, 7)).includes(date)) showOver = true;
  if (!document.getElementById(boxId(date, field))) showDay(date);
  document.getElementById(boxId(date, field))?.focus();
}

function move(from: HTMLInputElement, step: 1 | -1): void {
  const field = from.dataset.field as Field;
  if (typing === from) commit();
  if (wide.matches) return neighbour($("boxes"), from, step)?.focus();
  let next = addDays(day, step);
  while (field === "jumuah" && !isFriday(toMs(next))) next = addDays(next, step);
  showDay(next, `#${boxId(next, field)}`);
}

/* ---------- drawing ---------- */

function render(): void {
  typing = null;
  const known = [...store.days.keys(), today(), month + "-01"].sort();
  const options: string[] = [];
  for (let ms = toMs(known[0]!.slice(0, 7) + "-01"), end = addMonths(toMs(known.at(-1)!), 12); ms <= end; ms = addMonths(ms, 1)) options.push(toDate(ms).slice(0, 7));
  $("month-title").textContent = monthOf(month);
  $("month-pick").innerHTML = options.map((m) => `<option value="${m}"${m === month ? " selected" : ""}>${monthOf(m)}</option>`).join("");
  const over = daysOver(month).length;
  $("show-over").hidden = !wide.matches || showOver || !over;
  $("show-over").textContent = `Show the ${count(over, "day")} before today`;
  $("boxes").innerHTML = wide.matches ? monthTable(month, showOver) : dayForm(month, day);
  refresh();
  // After the page has been laid out, because it may still be hidden here.
  requestAnimationFrame(() => {
    const current = $("boxes").querySelector<HTMLElement>(".day-strip [aria-current]");
    if (current) current.parentElement!.scrollLeft = current.offsetLeft - current.parentElement!.clientWidth / 2 + current.offsetWidth / 2;
  });
}

function refresh(): void {
  const save = $("save"), topOf = (): number | null => (save.getClientRects().length ? save.getBoundingClientRect().top : null);
  const before = topOf();
  problems = plan(store.days, edits.patches).problems;
  paint($("boxes"), edits, problems, typing);
  drawOffer();
  drawDock();
  // At the very end of the page the bar would grow downwards, and move Save away from under the finger that is pressing it.
  const after = topOf();
  if (before !== null && after !== null && before !== after) scrollBy({ top: after - before, behavior: "instant" });
}

function drawDock(): void {
  const n = edits.size, unread = edits.unreadBoxes, groups = groupProblems(problems.filter((p) => !isMissing(edits, p)));
  const missing = [...new Set(problems.filter((p) => isMissing(edits, p)).map((p) => p.date))];
  const lines: string[] = [];
  const line = (stop: boolean, text: string, date: string, field: Field, what = stop ? "Put right" : "Check"): void =>
    void lines.push(`<li class="${stop ? "stop" : "look"}"><span><b>${what}:</b> ${text}</span> <button type="button" class="link" data-go="${date}" data-field="${field}">Show me</button></li>`);
  for (const u of unread) line(true, `“${escape(u.text)}” isn’t a time (${LABEL[u.field]}, ${shortDateOf(u.date)})`, u.date, u.field);
  for (const date of missing) line(false, `the six beginning times on ${dateOf(date)}`, date, problems.find((p) => p.date === date && isMissing(edits, p))!.field, "Still needed");
  for (const g of groups) line(g.level === "error", `${escape(g.text)} ${where(g.dates)}`, g.dates[0]!, g.field);

  const stops = unread.length + missing.length + groups.filter((g) => g.level === "error").length;
  $("dock-count").textContent = n ? changeCount(edits) : "";
  $("dock-problems").innerHTML = lines.slice(0, 3).join("") + (lines.length > 3 ? `<li>${count(lines.length - 3, "more thing")} to look at after these</li>` : "");
  const button = $<HTMLButtonElement>("save");
  button.disabled = stops > 0;
  button.textContent = `Save ${count(edits.dates.length, "day")}${!stops && groups.length ? " as they are" : ""}`;
  $("dock-actions").hidden = !n;
  $("dock").hidden = !n && $("dock-note").hidden;
  if (n && $("dock-note").dataset.for === "saved") say("");
}

function say(text: string, kind: "done" | "wrong" = "done", about = ""): void {
  note($("dock-note"), text, kind);
  $("dock-note").dataset.for = about;
  $("dock").hidden = !edits.size && !text;
}

/* ---------- a box that was typed in ---------- */

function commit(): void {
  const input = typing!;
  typing = null;
  const date = input.dataset.date!, field = input.dataset.field as Field, text = input.value.trim();
  const before = edits.now(date, field), was = edits.was(date, field);
  if (text === (edits.textIn(date, field) ?? boxText(before))) return;
  say("");
  if (!text) {
    edits.put(date, field, null);
    if (was != null) say(`A saved time can be changed but not taken away, so ${LABEL[field]} on ${dayOf(date)} is back to ${boxText(was)}.`);
    if (offer?.date === date && offer.field === field) offer = null;
  } else {
    const value = readTyped(text, field);
    if (value == null) edits.putUnread(date, field, text);
    else {
      edits.put(date, field, value);
      if (field.endsWith("_jamaat") || field === "jumuah") offer = makeOffer(date, field, value, before);
    }
  }
  refresh();
}

/* ---------- the same time for the days after ---------- */

function makeOffer(date: string, field: Field, value: Minutes, before: Minutes | null): Offer | null {
  const next = edits.after(date, field, "9999-12-31")[0];
  if (!next || value === before || !edits.changed(date, field) || edits.now(next, field) === value) return null;
  const until = edits.oldTimeUntil(date, field, before) ?? "";
  // Maghrib jamaat follows the sun from day to day, so it is only worth asking where it has been standing still.
  return !until && field === "maghrib_jamaat" ? null : { date, field, value, until, copied: null };
}

const offerDays = (o: Offer): string[] => (o.until ? edits.after(o.date, o.field, o.until) : []);

function offerButton(o: Offer): string {
  const all = offerDays(o), unit = o.field === "jumuah" ? "Friday" : "day";
  // The date in words, because the date box may show it month first.
  return all.length ? `Use it until ${shortDayOf(all.at(-1)!)}, ${count(all.length, `more ${unit}`)}` : "Choose the last day";
}

function drawOffer(): void {
  const place = $(wide.matches ? "offer-dock" : "offer-day"), other = $(wide.matches ? "offer-day" : "offer-dock");
  other.hidden = true;
  other.innerHTML = "";
  // A time that needs a look itself is not one to spread.
  const doubtful = !!offer && !offer.copied && problems.some((p) => p.date === offer!.date && p.field === offer!.field);
  place.hidden = !offer || doubtful;
  if (!offer || doubtful) return void (place.innerHTML = "");
  const { date, field, value, until, copied } = offer, name = LABEL[field], time = boxText(value);
  if (copied) {
    place.innerHTML = `<p><b>${name} is ${time}</b> from ${shortDateOf(date)} to ${shortDateOf(until)}.</p><button type="button" class="button" data-offer="back">Take that back</button>`;
    return;
  }
  const all = edits.after(date, field, "9999-12-31"), next = all[0]!;
  const why = until
    ? all.at(-1)! > until ? `${name} has its own time again from ${shortDateOf(all.find((d) => d > until)!)}.` : "That is the last day with times."
    : `${shortDateOf(next)} already has its own time, ${boxText(edits.now(next, field)) || "none"}.`;
  place.innerHTML = `<p><b>Use ${time} for ${name} on the ${field === "jumuah" ? "Fridays" : "days"} after ${shortDayOf(date)} too?</b> ${why}</p>
<div class="offer-do"><label>Up to <input type="date" id="offer-until" value="${until}" min="${next}" max="${all.at(-1)!}"></label><button type="button" class="button" data-offer="use"${offerDays(offer).length ? "" : " disabled"}>${offerButton(offer)}</button><button type="button" class="link" data-offer="no">No, just this day</button></div>`;
}

function onOfferDate(event: Event): void {
  const input = event.target as HTMLInputElement;
  if (!offer || input.id !== "offer-until") return;
  offer.until = isRealDate(input.value) ? input.value : "";
  const button = input.closest(".offer")!.querySelector<HTMLButtonElement>("[data-offer=use]")!;
  button.disabled = !offerDays(offer).length;
  button.textContent = offerButton(offer);
}

function onOfferClick(event: Event): void {
  const action = (event.target as Element).closest<HTMLElement>("[data-offer]")?.dataset.offer;
  if (!offer || !action) return;
  const { date, field, value } = offer;
  if (action === "use") {
    offer.copied = offerDays(offer).map((d) => ({ date: d, value: edits.changed(d, field) ? edits.now(d, field) : null }));
    for (const c of offer.copied) edits.put(c.date, field, value);
    offer.until = offer.copied.at(-1)!.date;
  } else if (action === "back") {
    for (const c of offer.copied!) edits.put(c.date, field, c.value);
    offer = makeOffer(date, field, value, edits.was(date, field));
  } else offer = null;
  refresh();
  document.querySelector<HTMLElement>("[data-offer]:not([hidden])")?.focus();
}

/* ---------- saving ---------- */

/** "Changed Isha Jama’ah, 1 to 14 January 2027" */
function describe(patches: readonly DayPatch[]): string {
  const fields = FIELDS.filter((f) => patches.some((p) => p[f] !== undefined));
  return `${fields.length <= 3 ? `Changed ${list(fields.map((f) => LABEL[f]))}` : "Typed in times"}, ${days(patches.map((p) => p.date))}`.slice(0, 120);
}

async function save(): Promise<void> {
  const patches = edits.patches, what = describe(patches), discard = $<HTMLButtonElement>("discard");
  discard.disabled = true;
  try {
    await saveAndLoad({
      send: () => busy($<HTMLButtonElement>("save"), "Saving", () => saveDays(what, patches)),
      isSaved: () => holds(patches),
      settled(done) {
        offer = null;
        keep(patches);
        edits.settle();
        say(savedDays(done), "done", "saved");
        refresh();
      },
    });
  } catch (error) {
    fail($("dock-note"), error);
    $("dock-note").dataset.for = "failed";
  } finally {
    discard.disabled = false;
  }
}

async function discard(): Promise<void> {
  $("dock-line").hidden = true;
  const yes = await ask($("dock-ask"), `Discard ${changeCount(edits)}? The boxes go back to the saved times.`, "Discard them", "Keep them");
  $("dock-line").hidden = false;
  if (!yes) return;
  edits.clear();
  offer = null;
  say("");
  render();
  void catchUp();
}

/** After an import: the month on show, if it changed, or else the first month that did. */
export function showMonthOf(dates: readonly string[]): void {
  if (dates.length && !dates.some((d) => d.startsWith(month))) showMonth(dates[0]!.slice(0, 7));
}
