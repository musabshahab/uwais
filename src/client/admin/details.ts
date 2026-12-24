/** The mosque's name and contact details, and a few settings for the pages. */

import { hijri } from "../../shared/hijri.ts";
import { escape } from "../../shared/html.ts";
import { startOf } from "../../shared/ramadan.ts";
import type { Site } from "../../shared/site.ts";
import { hijriText } from "../../shared/words.ts";
import { DAY_MS, longDate, toDate, toMs } from "../../shared/times.ts";
import { $ } from "../dom.ts";
import { saveSite } from "./api.ts";
import { field } from "./field.ts";
import { busy, fail, guard, note } from "./notes.ts";
import { today } from "./say.ts";
import { onLoad, saveAndLoad, store } from "./store.ts";

const SHIFTS: [number, string][] = [
  [-2, "two days back"],
  [-1, "one day back, when the moon was sighted a day later"],
  [0, "as calculated"],
  [1, "one day on, when the moon was sighted a day earlier"],
  [2, "two days on"],
];
/** Which day Ramadan can start on instead of the calculated one, for the Ramadan that is on or comes next. */
const STARTS: [number, string][] = [
  [-1, "one day earlier"],
  [0, "as calculated"],
  [1, "one day later"],
];
/** What is saved for a day that is still offered. The choice of another year counts for nothing any more. */
const chosen = (days: number, calculated: number): string => (days ? toDate(calculated + days * DAY_MS) : "");
const stillOffered = (saved: string): string => (STARTS.some(([n]) => chosen(n, startOf(toMs(today()), saved).calculated) === saved) ? saved : "");
let started = "";

export function startDetails(): void {
  guard(changed);
  onLoad(() => {
    // Someone may be half way through typing when another part of the page saves.
    if (!changed() && started !== JSON.stringify(asTyped(store.site))) draw();
  });
}

function draw(): void {
  const { site } = store, now = toMs(today()), { calculated } = startOf(now, site.ramadan), ramadan = stillOffered(site.ramadan);
  $("details").innerHTML = `<form class="form" id="details-form" novalidate>
<section><h2>Name and contact</h2><p>These show on every page of the website. Leave out anything you don’t want shown.</p>
${field({ name: "name", label: "Name", value: site.name, attributes: 'maxlength="60" autocomplete="off"' })}
${field({ name: "address", label: "Address", value: site.address, attributes: 'maxlength="200" autocomplete="off"' })}
<div class="pair">${field({ name: "phone", label: "Phone", value: site.phone, attributes: 'type="tel" maxlength="40" autocomplete="off"' })}
${field({ name: "email", label: "Email", value: site.email, attributes: 'type="email" maxlength="120" autocomplete="off"' })}</div></section>
<section><h2>Islamic date</h2><fieldset class="shift"><legend>Which date is it today?</legend><p>The date is calculated. Move it when the moon is sighted earlier or later, and put it back when the next month starts.</p>
${SHIFTS.map(([n, why]) => `<label class="choice"><input type="radio" name="hijriShift" value="${n}"${site.hijriShift === n ? " checked" : ""}><span><b>${hijriText(now, n)}</b> ${why}</span></label>`).join("")}</fieldset>
<fieldset class="shift"><legend>On which day does Ramadan ${hijri(calculated + 9 * DAY_MS).year} start?</legend><p>Change this when the moon is sighted earlier or later. It moves the Ramadan calendar, but not the times: under Times, give the day that joins Ramadan its Ramadan Jama’ah times, and the day that leaves it the usual ones.</p>
${STARTS.map(([n, why]) => `<label class="choice"><input type="radio" name="ramadan" value="${chosen(n, calculated)}"${ramadan === chosen(n, calculated) ? " checked" : ""}><span><b>${longDate(calculated + n * DAY_MS)}</b> ${why}</span></label>`).join("")}</fieldset></section>
<section><h2>TV screen</h2>${field({ name: "quiet", label: "Minutes to ask for silence at each Jama’ah", help: "The TV asks people to silence their phones, then goes back to the times. 0 turns this off.", value: String(site.quiet), attributes: 'inputmode="numeric" maxlength="2" autocomplete="off"' })}</section>
<p id="details-note" class="note" hidden></p><div class="actions"><button type="submit" class="button first">Save the details</button></div></form>`;
  started = JSON.stringify(read());
  const form = $<HTMLFormElement>("details-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void save(form);
  });
}

type Typed = Omit<Site, "quiet"> & { quiet: string };
const asTyped = ({ name, address, phone, email, hijriShift, ramadan, quiet }: Site): Typed => ({ name, address, phone, email, hijriShift, ramadan: stillOffered(ramadan), quiet: String(quiet) });

function read(): Typed {
  const data = new FormData($<HTMLFormElement>("details-form")), text = (name: string): string => String(data.get(name) ?? "").trim();
  return { name: text("name"), address: text("address"), phone: text("phone"), email: text("email"), hijriShift: Number(text("hijriShift")), ramadan: text("ramadan"), quiet: text("quiet") };
}

const changed = (): boolean => document.getElementById("details-form") !== null && JSON.stringify(read()) !== started;

async function save(form: HTMLFormElement): Promise<void> {
  const typed = read(), quiet = Number(typed.quiet), before = JSON.parse(started) as Typed;
  const wrong = !typed.name ? ["name", "The site needs a name."]
    : typed.email && !/^\S+@\S+\.\S+$/.test(typed.email) ? ["email", "That email address isn’t complete."]
    : !/^\d+$/.test(typed.quiet) || quiet > 60 ? ["quiet", "Type a whole number of minutes from 0 to 60."] : null;
  const place = $("details-note");
  if (wrong) {
    const box = form.querySelector<HTMLElement>(`[name=${wrong[0]!}]`)!;
    box.closest(".field")!.append(place);
    note(place, wrong[1]!, "wrong");
    return box.focus();
  }
  form.querySelector(".actions")!.before(place);
  note(place, "");
  // Only what was changed here, so that what someone else saved in the meantime stays.
  const news: Partial<Site> = { ...typed, quiet };
  for (const name of Object.keys(typed) as (keyof Site)[]) if (typed[name] === before[name]) delete news[name];
  try {
    await busy(form.querySelector<HTMLButtonElement>("[type=submit]"), "Saving", () => saveAndLoad({
      send: () => saveSite(news),
      isSaved: () => (Object.keys(news) as (keyof Site)[]).every((name) => news[name] === store.site[name]),
      settled: () => void (started = JSON.stringify(typed)),
    }));
    note($("details-note"), "Saved. The website and the TV show the new details.");
  } catch (error) {
    // These may have been saved or not, so next time they are sent whatever is in their boxes by then.
    for (const name of Object.keys(news) as (keyof Site)[]) delete (before as Partial<Typed>)[name];
    started = JSON.stringify(before);
    fail($("details-note"), error);
  }
}
