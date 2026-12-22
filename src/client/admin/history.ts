/** The latest changes to the times, and taking back the last one. */

import { escape } from "../../shared/html.ts";
import { $ } from "../dom.ts";
import { undo, type Change } from "./api.ts";
import { ask, busy, fail, note } from "./notes.ts";
import { count, list, moment } from "./say.ts";
import { load, loadAfter, onLoad, store } from "./store.ts";

const FEW = 3;
let all = false;

export function startHistory(): void {
  $("history").innerHTML = `<h2 id="history-title">Latest changes</h2><ol id="changes" class="changes-list"></ol><div id="undo-ask" hidden></div><p id="undo-note" class="note" hidden></p><button type="button" class="link" id="more-changes"></button>`;
  $("more-changes").addEventListener("click", () => {
    all = !all;
    draw();
  });
  $("changes").addEventListener("click", (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>("[data-undo]");
    if (button) void takeBack(button);
  });
  onLoad(() => {
    note($("undo-note"), "");
    draw();
  });
}

const did = (c: Change): string =>
  list([c.added ? `${count(c.added, "day")} added` : "", c.changed ? `${count(c.changed, "day")} changed` : ""].filter(Boolean)) || "nothing changed";

function draw(): void {
  const { changes } = store, latest = changes.find((c) => !c.undone_at);
  // The one that can be undone is always in sight.
  const few = Math.max(FEW, latest ? changes.indexOf(latest) + 1 : 0);
  $("changes").innerHTML = changes.slice(0, all ? undefined : few).map((c) =>
    `<li${c.undone_at ? ' class="undone"' : ""}><p><b>${escape(c.what)}</b><br>${did(c)}, by ${escape(c.who)}, ${moment(c.at)}${c.undone_at ? `. Undone ${moment(c.undone_at)}` : ""}</p>${
      c === latest ? `<button type="button" class="button" data-undo="${c.id}">Undo</button>` : ""}</li>`).join("") || "<li><p>Nothing has been changed yet.</p></li>";
  $("more-changes").hidden = changes.length <= few;
  $("more-changes").textContent = all ? "Show fewer" : `Show the last ${changes.length}`;
}

async function takeBack(button: HTMLButtonElement): Promise<void> {
  const change = store.changes.find((c) => c.id === Number(button.dataset.undo));
  if (!change) return;
  note($("undo-note"), "");
  const what = [
    change.added ? `the ${change.added === 1 ? "day" : count(change.added, "day")} it added will have no times` : "",
    change.changed ? `the ${change.changed === 1 ? "day" : count(change.changed, "day")} it changed will go back to the times from before` : "",
  ].filter(Boolean);
  button.hidden = true;
  const yes = await ask($("undo-ask"), `Undo “${change.what}”? ${list(what).replace(/^t/, "T")}.`, "Undo this change", "Leave it");
  button.hidden = false;
  if (!yes) return void button.focus();
  try {
    await busy(button, "Undoing", () => undo(change.id));
    await load();
    note($("undo-note"), "Undone. The website shows the times from before.");
  } catch (error) {
    await loadAfter(error);
    fail($("undo-note"), error);
  }
}
