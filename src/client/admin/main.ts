/** The mosque office: starts each part of the page and switches between them. */

import { $, setText } from "../dom.ts";
import { startAnnouncements } from "./announcements.ts";
import { startDetails } from "./details.ts";
import { goTo, startHand } from "./hand.ts";
import { startHistory } from "./history.ts";
import { showImport, startImport } from "./importer.ts";
import { askBeforeLeaving, fail, signedInAgain } from "./notes.ts";
import { status } from "./status.ts";
import { load, onLoad, store } from "./store.ts";

const PARTS = ["times", "announcements", "details"] as const;
type Part = (typeof PARTS)[number];
const partNow = (): Part => PARTS.find((p) => location.hash === `#${p}`) ?? "times";

function drawHead(): void {
  const part = partNow(), { site } = store;
  const now = part === "times" ? status()
    : { title: part === "announcements" ? "Announcements" : "Mosque details", detail: "", todo: null };
  setText($("headline"), now.title);
  setText($("subline"), now.detail);
  const todo = $("todo");
  todo.hidden = !now.todo;
  setText(todo, now.todo?.words ?? "");
  todo.onclick = () => (now.todo?.day ? goTo(now.todo.day, "fajr") : showImport());
  setText($("mosque"), site.name);
  setText($("who"), `Signed in as ${store.who}`);
  document.title = `${part === "times" ? "Prayer times" : now.title}, ${site.name} office`;
}

function show(): void {
  const part = partNow();
  for (const p of PARTS) $(p).hidden = p !== part;
  for (const link of document.querySelectorAll(".tabs a")) {
    if (link.getAttribute("href") === `#${part}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  drawHead();
}

/** On a phone, putting one day right comes first. With room, importing does, beside the latest changes. */
const phone = matchMedia("(max-width: 743px)"), roomy = matchMedia("(min-width: 1100px)");
function arrange(): void {
  const order = phone.matches ? ["month", "import", "history"] : roomy.matches ? ["import", "history", "month"] : ["import", "month", "history"];
  $("desk").append(...order.map((id) => $(id)));
}
phone.addEventListener("change", arrange);
roomy.addEventListener("change", arrange);
arrange();

startImport();
startHistory();
startHand();
startAnnouncements();
startDetails();
askBeforeLeaving(document.querySelectorAll<HTMLAnchorElement>("a[href='/cdn-cgi/access/logout']"), $("leave-ask"));
onLoad(() => {
  signedInAgain();
  drawHead();
});

async function begin(): Promise<void> {
  try {
    await load();
  } catch (error) {
    setText($("headline"), "The office can’t open just now");
    return fail($("trouble"), error);
  }
  show();
  // Someone else may have saved something while this page was out of sight.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !document.body.classList.contains("reviewing")) load(true).catch(() => undefined);
  });
  addEventListener("hashchange", () => {
    show();
    scrollTo(0, 0);
    $("headline").focus({ preventScroll: true });
  });
}
void begin();
