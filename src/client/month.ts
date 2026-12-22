import { addMonths, monthHead, monthKey, monthOf, monthTable, pickMonth } from "../shared/month.ts";
import { $, setText, stillness } from "./dom.ts";
import { Live } from "./live.ts";
import { startApp } from "./pwa.ts";

const live = new Live(() => show());
const asked = (): string | null => new URLSearchParams(location.search).get("month");

let today = live.clock().day;
let month = pickMonth(live.table, asked(), today);

function show(): void {
  today = live.clock().day;
  const shift = live.payload.site.hijriShift, { title, note } = monthHead(live.table, month, shift);
  setText($("mname"), title);
  setText($("msub"), note);
  $("mt").innerHTML = monthTable(live.table, month, today, shift);
  document.title = `${title} timetable, ${live.payload.site.name}`;
  limits();
}

function limits(): void {
  const { table } = live;
  $<HTMLButtonElement>("mprev").disabled = table.empty || month <= monthOf(table.first);
  $<HTMLButtonElement>("mnext").disabled = table.empty || month >= monthOf(table.last);
}

function turn(to: number): void {
  month = pickMonth(live.table, monthKey(to), today);
  history.pushState(null, "", month === monthOf(today) ? "/timetable" : `/timetable?month=${monthKey(month)}`);
  show();
}

$("mprev").onclick = () => turn(addMonths(month, -1));
$("mnext").onclick = () => turn(addMonths(month, 1));
$("mtoday").onclick = () => {
  if (month !== monthOf(today)) turn(today);
  document.getElementById("today-row")?.scrollIntoView({ block: "center", behavior: stillness.matches ? "auto" : "smooth" });
};
$("mprint").onclick = () => print();
addEventListener("popstate", () => {
  month = pickMonth(live.table, asked(), today);
  show();
});

// The page may be a stored copy written for another month, so it is written again here.
show();

// It may also stay open for days, or learn from the server that this device's date is wrong.
setInterval(() => {
  const { day } = live.clock();
  if (day === today) return;
  if (!asked()) month = pickMonth(live.table, null, day);
  show();
}, 1000);
live.follow(10);
startApp();
