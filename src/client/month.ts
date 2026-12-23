import { addMonths, monthBody, monthHead, monthKey, monthLinks, monthLook, monthOf, monthPath, pickMonth } from "../shared/month.ts";
import { toMs } from "../shared/times.ts";
import { $, setHtml, setText, stillness } from "./dom.ts";
import { Live } from "./live.ts";
import { paper } from "./paper.ts";
import { startApp } from "./pwa.ts";
import { town } from "./town.ts";

const live = new Live(() => show());
const asked = (): string | null => new URLSearchParams(location.search).get("month");

let today = live.clock().day;
let month = pickMonth(live.table, asked(), today);
/** Whether the list of new times is open. It stays as it is when another month or a changed time is shown. */
let open = false;
const news = (): HTMLDetailsElement | null => document.querySelector("details.mnew");

function show(): void {
  open = news()?.open ?? open;
  today = live.clock().day;
  // Today decides how far a visitor can turn, so the address may mean another month than a moment ago.
  month = pickMonth(live.table, asked(), today);
  const { table } = live, shift = live.payload.site.hijriShift, { title, note } = monthHead(table, month, shift);
  setText($("mname"), title);
  setText($("msub"), note);
  setHtml($("mbody"), monthBody(table, month, today, shift));
  const list = news();
  if (list) list.open = open;
  // Always ready, because the browser’s own menu prints too, not only the button.
  setHtml($("paper"), paper(table, month, live.payload.site, location.host));
  document.title = `${title} timetable, ${live.payload.site.name}`;
  // The Share button of a phone's browser may send this address, and not the one in its bar.
  document.querySelector<HTMLLinkElement>("link[rel=canonical]")!.href = location.origin + monthPath(month, today);
  $<HTMLButtonElement>("mprev").disabled = table.empty || month <= monthOf(table.first);
  $<HTMLButtonElement>("mnext").disabled = table.empty || month >= monthOf(table.end(today));

  const months = $("months");
  setHtml(months, monthLinks(table, month, today));
  const on = months.querySelector<HTMLElement>("[aria-current]");
  // The row of months is wider than a phone.
  if (on) months.scrollLeft = on.offsetLeft - (months.clientWidth - on.offsetWidth) / 2;
}

function turn(ms: number): void {
  month = pickMonth(live.table, monthKey(ms), today);
  const to = monthPath(month, today);
  // Like a link to the open page, the month that is already open is no new step back.
  if (to !== location.pathname + location.search) history.pushState(null, "", to);
  show();
}

$("mprev").onclick = () => turn(addMonths(month, -1));
$("mnext").onclick = () => turn(addMonths(month, 1));
$("months").onclick = (e) => {
  const link = (e.target as Element).closest<HTMLElement>("[data-month]");
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  turn(toMs(`${link.dataset.month}-01`));
  $("months").querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true });
};
$("mtoday").onclick = () => {
  if (month !== monthOf(today)) turn(today);
  document.getElementById("today-row")?.scrollIntoView({ block: "center", behavior: stillness.matches ? "auto" : "smooth" });
};
$("mprint").onclick = () => print();
addEventListener("popstate", show);

/** Light while the sun is up, dark while it is down. */
function light(): void {
  const { day, minutes } = live.clock(), look = monthLook(live.table.day(day), minutes), root = document.documentElement.dataset;
  if (root.look !== look) root.look = look;
}

$("town").innerHTML = town();
// The page may be a stored copy written for another month, so it is written again here.
light();
show();

// It may also stay open for days, or learn from the server that this device's date is wrong.
setInterval(() => {
  light();
  if (live.clock().day !== today) show();
}, 1000);
live.follow(10);
startApp();
