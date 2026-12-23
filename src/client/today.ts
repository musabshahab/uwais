import { belowTheSky } from "../shared/below.ts";
import { whatsNext } from "../shared/day.ts";
import { onPath } from "../shared/path.ts";
import { DAY_MS, isRealDate, longDate, toDate, toMs } from "../shared/times.ts";
import { anotherDay, headline, hijriText } from "../shared/words.ts";
import { Alive } from "./alive.ts";
import { markedColumn, showHeadline, showTimes } from "./board.ts";
import { $, setHtml, setText, stillness } from "./dom.ts";
import { Live } from "./live.ts";
import { startApp } from "./pwa.ts";
import { Scene } from "./scene.ts";

const live = new Live(() => {
  drawn.key = "";
  show();
});
const alive = new Alive($<HTMLCanvasElement>("alive"), $("twinkle")), scene = new Scene(false, alive);

const asked = new URLSearchParams(location.search).get("date");
/** Another day that someone wants to see, or null for today. The time of day is always the real one. */
let chosen = asked && isRealDate(asked) ? toMs(asked) : null;

let drawn = { key: "", when: 0 };

function show(): void {
  const { table, payload } = live, { day: today, minutes } = live.clock();
  // A day that was chosen stays, until it is today.
  if (chosen === today) choose(null);
  const ms = chosen ?? today, day = table.day(ms), next = whatsNext(table, ms, minutes, payload.site.quiet);
  showHeadline(chosen == null ? headline(table, next, ms, minutes, live.now()) : anotherDay(table, ms));

  const key = `${today} ${ms} ${next?.ahead} ${next?.i} ${next?.kind}`;
  // The sun moves too slowly to redraw it every second.
  if (key === drawn.key && Date.now() - drawn.when < 5000) return;
  if (key !== drawn.key) {
    setHtml($("below"), belowTheSky(table, payload.notices, today));
    showTimes(day, next);
    setText($("greg"), longDate(ms));
    setText($("hijri"), hijriText(ms, payload.site.hijriShift));
    document.querySelector(".hero")!.setAttribute("aria-label", chosen == null ? "Today" : longDate(ms));
    $<HTMLButtonElement>("before").disabled = !(ms > table.first);
    $<HTMLButtonElement>("after").disabled = !(ms < table.end(today));
    $("back").hidden = chosen == null;
  }
  drawn = { key, when: Date.now() };
  scene.draw({ day, minutes, sun: onPath(table, ms, minutes), column: markedColumn(next), doorsOpen: next?.kind !== "athan" });
}

function choose(day: number | null): void {
  chosen = day;
  history.replaceState(null, "", day == null ? "/" : `/?date=${toDate(day)}`);
}

function stepDay(n: number): void {
  choose((chosen ?? live.clock().day) + n * DAY_MS);
  show();
}

$("before").onclick = () => stepDay(-1);
$("after").onclick = () => stepDay(1);
$("back").onclick = () => {
  choose(null);
  show();
};

/* ---------- keeping up ---------- */

function layOut(): void {
  scene.measure();
  drawn.when = 0;
  show();
}
const sizes = new ResizeObserver(layOut);
for (const sel of [".hero", "#land", ".next", "#back"]) sizes.observe(document.querySelector(sel)!);
void document.fonts.ready.then(layOut);

setInterval(show, 1000);
if (!stillness.matches) {
  scene.animate(15);
  alive.start();
}
live.follow(10);
startApp();
