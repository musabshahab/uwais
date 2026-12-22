/** Announcements on the site and the TV: the list, and the form to write one. */

import { escape } from "../../shared/html.ts";
import { MAX_NOTICE, type Notice, type NoticeSky } from "../../shared/site.ts";
import { $ } from "../dom.ts";
import { deleteNotice, saveNotice } from "./api.ts";
import { field } from "./field.ts";
import { ask, busy, fail, guard, note } from "./notes.ts";
import { dateOf, today } from "./say.ts";
import { load, onLoad, saveAndLoad, store } from "./store.ts";

const SKIES: [NoticeSky, string][] = [["dawn", "Dawn"], ["day", "Day"], ["sunset", "Sunset"], ["night", "Night"]];
type Draft = Omit<Notice, "id">;
const EMPTY: Draft = { label: "", title: "", body: "", tv: "", sky: "day", from: null, until: null };

/** The announcement in the form: its id, or null for a new one. Undefined while the form is closed. */
let editing: number | null | undefined;
let started = "";
/** Counts the presses on Edit, because only the last one opens a form. */
let presses = 0;

export function startAnnouncements(): void {
  $("announcements").innerHTML = `<div class="part-head"><p>These show on the website under the prayer times, and as one line each on the TV.</p><button type="button" class="button first" id="new-notice">Write an announcement</button></div>
<p id="notice-note" class="note" hidden></p><div id="notice-form" hidden></div><div id="notice-list"></div>`;
  $("new-notice").addEventListener("click", () => openForm(null));
  $("notice-list").addEventListener("click", (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>("button[data-id]"), id = Number(button?.dataset.id);
    if (button?.dataset.do === "edit") void edit(button, id);
    if (button?.dataset.do === "delete") void remove(button, id);
  });
  guard(changed);
  onLoad(drawList);
}

/* ---------- the list ---------- */

type When = "now" | "soon" | "over";
const whenOf = (n: Notice, now: string): When => (n.until && n.until < now ? "over" : n.from && n.from > now ? "soon" : "now");
const TITLES: Record<When, string> = { now: "Showing now", soon: "Coming up", over: "Finished" };

function datesOf(n: Notice, when: When): string {
  if (when === "over") return `Finished on ${dateOf(n.until!)}`;
  if (when === "soon") return `Shows from ${dateOf(n.from!)}${n.until ? ` to ${dateOf(n.until)}` : ""}`;
  return n.until ? `Showing until ${dateOf(n.until)}` : "Showing until you delete it or give it a last day";
}

function drawList(): void {
  const now = today(), { notices } = store;
  $("notice-list").innerHTML = notices.length ? (["now", "soon", "over"] as const).map((when) => {
    const some = notices.filter((n) => whenOf(n, now) === when);
    return some.length ? `<section><h2>${TITLES[when]}</h2><ul class="notices">${some.map((n) => `<li><span class="strip ${n.sky}" aria-hidden="true"></span>
<div><h3>${escape(n.title)}</h3><p class="soft">${datesOf(n, when)}${n.label ? `. Over the picture: “${escape(n.label)}”` : ""}</p>${n.body ? `<div class="body">${paragraphs(n.body)}</div>` : ""}<p class="soft">On the TV: ${escape(n.tv || n.title)}</p></div>
<div class="actions"><button type="button" class="button" data-do="edit" data-id="${n.id}" aria-label="Edit ${escape(n.title)}">Edit</button><button type="button" class="button" data-do="delete" data-id="${n.id}" aria-label="Delete ${escape(n.title)}">Delete</button></div><div class="row-ask" hidden></div></li>`).join("")}</ul></section>` : "";
  }).join("") : `<p class="nothing">There are no announcements. The website leaves the space out until there is one.</p>`;
}

const paragraphs = (body: string): string => body.split(/\n{2,}/).filter(Boolean).map((p) => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`).join("");

async function remove(button: HTMLButtonElement, id: number): Promise<void> {
  const notice = store.notices.find((n) => n.id === id), row = button.closest("li")!;
  if (!notice || !(await ask(row.querySelector<HTMLElement>(".row-ask")!, `Delete “${notice.title}”? It can’t be brought back.`, "Delete it", "Keep it"))) return;
  try {
    await busy(button, "Deleting", () => saveAndLoad({
      send: () => deleteNotice(id),
      isSaved: () => !store.notices.some((n) => n.id === id),
      settled() {
        store.notices = store.notices.filter((n) => n.id !== id);
        drawList();
        if (editing === id) closeForm();
        showDone(`Deleted “${notice.title}”.`);
      },
    }));
  } catch (error) {
    fail($("notice-note"), error);
  }
}

function showDone(text: string): void {
  note($("notice-note"), text);
  $("new-notice").focus();
}

/** The form saves all of an announcement, so it has to start from the one that is saved now and not from an older one. */
async function edit(button: HTMLButtonElement, id: number): Promise<void> {
  const press = ++presses;
  try {
    await busy(button, "Opening", () => load(true));
  } catch (error) {
    return fail($("notice-note"), error);
  }
  // Someone who has gone on to something else in the meantime is left alone.
  if (press !== presses || editing !== undefined || $("announcements").hidden) return;
  if (store.notices.some((n) => n.id === id)) openForm(id);
  else note($("notice-note"), "Someone has deleted this announcement.", "wrong");
}

/* ---------- the form ---------- */

function openForm(id: number | null): void {
  const n: Draft = store.notices.find((x) => x.id === id) ?? EMPTY;
  editing = id;
  note($("notice-note"), "");
  const place = $("notice-form");
  place.innerHTML = `<form class="form" novalidate><h2>${id == null ? "New announcement" : "Edit announcement"}</h2>
<div class="two"><div class="fields">
${field({ name: "title", label: "Title", value: n.title, attributes: 'maxlength="90"' })}
${field({ name: "body", label: "Text", help: "Leave an empty line to start a new paragraph.", value: n.body, rows: 6 })}
${field({ name: "label", label: "A few words over the picture", help: "Such as when it happens: “Saturday 9 January, after Asr”. You can leave it empty.", value: n.label, attributes: 'maxlength="40"' })}
${field({ name: "tv", label: "One line for the TV", help: "Left empty, the TV shows the title.", value: n.tv, attributes: 'maxlength="140"' })}
<div class="pair">${field({ name: "from", label: "First day to show it", help: "Empty means straight away. Until then it is hidden, but not secret.", value: n.from ?? "", attributes: 'type="date"' })}
${field({ name: "until", label: "Last day to show it", help: "Empty means until you delete it.", value: n.until ?? "", attributes: 'type="date"' })}</div>
</div><div>
<fieldset class="skies"><legend>Picture</legend>${SKIES.map(([sky, name]) => `<label><input type="radio" name="sky" value="${sky}"${n.sky === sky ? " checked" : ""}><span class="strip ${sky}"></span>${name}</label>`).join("")}</fieldset>
<div class="preview" aria-hidden="true"><p class="soft">On the website</p><div class="strip"><span></span></div><h3></h3><div class="body"></div></div>
</div></div>
<p id="form-note" class="note" hidden></p><div class="actions"><button type="submit" class="button first">${id == null ? "Add this announcement" : "Save the changes"}</button><button type="button" class="button" id="form-close">Cancel</button></div><div id="form-ask" hidden></div></form>`;
  place.hidden = false;
  $("new-notice").hidden = $("notice-list").hidden = true;
  const form = place.querySelector("form")!;
  started = JSON.stringify(read());
  form.addEventListener("input", preview);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void save(form.querySelector<HTMLButtonElement>("[type=submit]")!);
  });
  $("form-close").addEventListener("click", () => void cancel());
  preview();
  scrollTo(0, 0);
  form.querySelector<HTMLInputElement>("[name=title]")!.focus({ preventScroll: true });
}

function closeForm(): void {
  editing = undefined;
  $("notice-form").hidden = true;
  $("notice-form").inert = false;
  $("notice-form").innerHTML = "";
  $("new-notice").hidden = $("notice-list").hidden = false;
}

function read(): Draft {
  const data = new FormData($("notice-form").querySelector("form")!);
  const text = (name: string): string => String(data.get(name) ?? "").replace(/\r\n/g, "\n").trim();
  return { title: text("title"), body: text("body"), label: text("label"), tv: text("tv"), sky: text("sky") as NoticeSky, from: text("from") || null, until: text("until") || null };
}

const changed = (): boolean => editing !== undefined && JSON.stringify(read()) !== started;

function preview(): void {
  const n = read(), place = $("notice-form").querySelector(".preview")!;
  const strip = place.querySelector(".strip")!;
  strip.className = `strip ${n.sky}`;
  strip.firstElementChild!.textContent = n.label;
  place.querySelector("h3")!.textContent = n.title || "Your title";
  place.querySelector(".body")!.innerHTML = paragraphs(n.body);
}

async function cancel(): Promise<void> {
  if (changed() && !(await ask($("form-ask"), "Leave without saving this announcement?", "Leave without saving", "Keep writing"))) return;
  closeForm();
  $("new-notice").focus();
}

async function save(button: HTMLButtonElement): Promise<void> {
  const notice = read(), place = $("form-note"), id = editing ?? null;
  const over = notice.body.length - MAX_NOTICE;
  // A date without its year reads as no date at all, and one with two figures for its year as Roman times.
  const undated = ["from", "until"].find((name) => {
    const box = button.form!.querySelector<HTMLInputElement>(`[name=${name}]`)!;
    return box.validity.badInput || (box.value && box.value < "2000");
  });
  const wrong = !notice.title ? ["title", "Give the announcement a title."]
    : over > 0 ? ["body", `This is ${over.toLocaleString("en-GB")} ${over === 1 ? "character" : "characters"} too long. Shorten it to ${MAX_NOTICE.toLocaleString("en-GB")}.`]
    : undated ? [undated, "This date isn’t finished. Give it a day, a month and a year such as 2027."]
    : notice.from && notice.until && notice.until < notice.from ? ["until", "The last day is before the first day. Change one of them."] : null;
  if (wrong) {
    const box = button.form!.querySelector<HTMLElement>(`[name=${wrong[0]!}]`)!;
    box.closest(".field")!.append(place);
    note(place, wrong[1]!, "wrong");
    return box.focus();
  }
  button.parentElement!.before(place);
  note(place, "");
  // Only what was changed here, so that what someone else has changed since the form was opened stays.
  const before = JSON.parse(started) as Partial<Draft>;
  const mine = Object.fromEntries(Object.entries(notice).filter(([name, value]) => value !== before[name as keyof Draft])) as Partial<Draft>;
  // Held until it is known how it went, because the form closes then and whatever was typed in the meantime would be lost.
  $("notice-form").inert = true;
  try {
    await busy(button, "Saving", () => saveAndLoad({
      async send() {
        if (id != null) {
          await load(true);
          const { id: _, ...now }: Partial<Notice> = store.notices.find((n) => n.id === id) ?? {};
          Object.assign(notice, now, mine);
        }
        return saveNotice(id, notice);
      },
      isSaved: () => store.notices.some((n) => (id ?? n.id) === n.id && (Object.keys(notice) as (keyof Draft)[]).every((name) => n[name] === notice[name])),
      settled() {
        closeForm();
        const now = today();
        showDone(`Saved “${notice.title}”. ${notice.until && notice.until < now ? "Its last day has passed, so it isn’t showing."
          : notice.from && notice.from > now ? `It will show from ${dateOf(notice.from)}.` : "It is on the website and the TV now."}`);
      },
    }));
  } catch (error) {
    $("notice-form").inert = false;
    // These may have been saved or not, so next time they count as changed here whatever they are by then.
    for (const name of Object.keys(mine) as (keyof Draft)[]) delete before[name];
    started = JSON.stringify(before);
    if (id != null && !store.notices.some((n) => n.id === id)) becomeNew(button);
    button.focus();
    fail(place, error);
  }
}

/** Someone else has deleted the announcement in the form, so what is in it can only be added. */
function becomeNew(button: HTMLButtonElement): void {
  editing = null;
  started = "{}";
  $("notice-form").querySelector("h2")!.textContent = "New announcement";
  button.textContent = "Add this announcement";
}
