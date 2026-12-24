import { monthLinks } from "../shared/month.ts";
import { fastText, moonArch, nextFast, ramadanBody, ramadanHead, ramadanOf, type Ramadan } from "../shared/ramadan.ts";
import { light, scrollToToday, showMonths } from "./calendar.ts";
import { $, setHtml, setText } from "./dom.ts";
import { Live } from "./live.ts";
import { startApp } from "./pwa.ts";
import { ramadanPaper } from "./ramadan-paper.ts";
import { startSharing } from "./share.ts";
import { town } from "./town.ts";

const live = new Live(() => show());
let today = NaN;
let ramadan: Ramadan | null = null;

function show(): void {
  const { table, payload: { site } } = live;
  today = live.clock().day;
  ramadan = ramadanOf(table, today, site.ramadan);
  const { title, note } = ramadanHead(ramadan, today);
  setText($("mname"), title);
  setText($("msub"), note);
  document.title = `${title} timetable, ${site.name}`;
  showFast();
  setHtml($("mbody"), ramadanBody(table, ramadan, today));
  // Always ready, because the browser’s own menu prints too, not only the button.
  setHtml($("paper"), ramadan ? ramadanPaper(table, ramadan, today, site, location.host) : "");
  $("mtoday").hidden = !document.getElementById("today-row");
  showMonths(monthLinks(table, "ramadan", today, ramadan?.start ?? null));
}

/** The arch of moons, and under it the fast that is on or comes next, which changes when Isha begins. */
function showFast(): void {
  const next = ramadan && nextFast(ramadan, today, live.clock().minutes);
  setHtml($("moons"), ramadan ? moonArch(ramadan, next?.fast.n ?? null) : "");
  setHtml($("fasting"), fastText(next));
}

$("mtoday").onclick = scrollToToday;
$("mprint").onclick = () => print();

$("town").innerHTML = town();
// The page may be a stored copy from another day, so it is written again here.
light(live);
show();

// It may also stay open for days, or learn from the server that this device's date is wrong.
setInterval(() => {
  light(live);
  if (live.clock().day === today) showFast();
  else show();
}, 1000);
live.follow(10);
startApp();
startSharing();
