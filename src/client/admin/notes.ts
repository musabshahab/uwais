/** Saying how something went, asking before anything is undone or deleted, and guarding unsaved work. */

import { escape } from "../../shared/html.ts";
import { $ } from "../dom.ts";
import { Refused, SignedOut } from "./api.ts";

/** Shows one message in its place. An empty text clears it. */
export function note(place: HTMLElement, text: string, kind: "done" | "wrong" = "done"): void {
  place.classList.toggle("wrong", kind === "wrong");
  place.setAttribute("role", kind === "wrong" ? "alert" : "status");
  place.hidden = !text;
  place.textContent = text;
  if (text && kind === "wrong") place.scrollIntoView({ block: "nearest" });
}

/** Shows a failure where it happened. A lost sign-in gets its own message, with the way back in. */
export function fail(place: HTMLElement, error: unknown): void {
  if (error instanceof SignedOut) {
    note(place, "");
    askToSignIn(error);
  } else {
    if (!(error instanceof Refused)) console.error(error);
    note(place, error instanceof Refused ? error.message : "That didn’t work. Reload the page and try again.", "wrong");
  }
}

/* ---------- unsaved work ---------- */

const unsaved: (() => boolean)[] = [];
export const guard = (hasUnsaved: () => boolean): void => void unsaved.push(hasUnsaved);
const anythingUnsaved = (): boolean => unsaved.some((has) => has());

let leaving = false;
addEventListener("beforeunload", (event) => {
  if (!leaving && anythingUnsaved()) event.preventDefault();
});

/** Safari on an iPhone leaves a page without the browser's question, so the links that leave ask it themselves. */
export function askBeforeLeaving(links: Iterable<HTMLAnchorElement>, place: HTMLElement): void {
  for (const link of links) {
    link.addEventListener("click", async (event) => {
      if (!anythingUnsaved()) return;
      event.preventDefault();
      if (!(await ask(place, "Sign out without saving your changes?", "Sign out", "Stay here"))) return;
      leaving = true;
      location.href = link.href;
    });
  }
}

/* ---------- no way through to the server ---------- */

function askToSignIn({ message }: SignedOut): void {
  const place = $("reconnect");
  place.innerHTML = `<p><b>${escape(message)}</b>${anythingUnsaved()
    ? " Reloading loses what you haven’t saved. To keep it, sign in again in a new tab, then come back here and save."
    : ""}</p><div class="actions">${anythingUnsaved()
    ? `<a class="button first" href="/admin" target="_blank" rel="noopener">Sign in in a new tab</a>` : ""}<button type="button" class="button${anythingUnsaved() ? "" : " first"}" id="reload">Reload</button></div>`;
  place.hidden = false;
  $("reload").addEventListener("click", () => location.reload());
  place.focus();
}

/** Something was saved, but not everything could be read again. That only takes another try, not a reload that loses unsaved work. */
export function fellBehind(error: unknown, load: () => Promise<void>): void {
  if (error instanceof SignedOut) return askToSignIn(error);
  if (!(error instanceof Refused)) console.error(error);
  const place = $("reconnect");
  place.innerHTML = `<p><b>This page couldn’t be brought up to date.</b> Some of it may show what was there before.</p><div class="actions"><button type="button" class="button first">Bring it up to date</button></div>`;
  place.hidden = false;
  const button = place.querySelector("button")!;
  button.addEventListener("click", () => void busy(button, "Trying", load).catch((again: unknown) => fellBehind(again, load)));
}

export function reconnected(): void {
  $("reconnect").hidden = true;
}

/* ---------- questions ---------- */

/** Asks in the page itself. Resolves to true only for a clear yes. */
export function ask(place: HTMLElement, question: string, yes: string, no: string): Promise<boolean> {
  const before = document.activeElement;
  place.innerHTML = `<div class="ask" role="alertdialog" aria-label="Please confirm" tabindex="-1"><p>${escape(question)}</p><div class="actions"><button type="button" class="button first" data-yes>${escape(yes)}</button><button type="button" class="button" data-no>${escape(no)}</button></div></div>`;
  place.hidden = false;
  const box = place.firstElementChild as HTMLElement;
  box.focus({ preventScroll: true });
  box.scrollIntoView({ block: "nearest" });
  return new Promise((resolve) => {
    const answer = (value: boolean): void => {
      place.hidden = true;
      place.innerHTML = "";
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve(value);
    };
    box.querySelector("[data-yes]")!.addEventListener("click", () => answer(true));
    box.querySelector("[data-no]")!.addEventListener("click", () => answer(false));
    box.addEventListener("keydown", (e) => {
      if (e.key === "Escape") answer(false);
    });
  });
}

/** Runs something that takes a moment, with its button held so that it can't be pressed twice. */
export async function busy<T>(button: HTMLButtonElement | null, words: string, work: () => Promise<T>): Promise<T> {
  if (!button) return work();
  const label = button.textContent;
  button.disabled = true;
  button.textContent = words;
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}
