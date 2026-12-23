import { belowTheSky } from "../shared/below.ts";
import { whatsNext } from "../shared/day.ts";
import { onPath, pathTimes } from "../shared/path.ts";
import { DAY_MS, isRealDate, longDate, time12, toDate, toMs, type Minutes } from "../shared/times.ts";
import { anotherDay, headline, hijriText } from "../shared/words.ts";
import { markedColumn, showHeadline, showTimes } from "./board.ts";
import { $, setHtml, setText, stillness } from "./dom.ts";
import { Live } from "./live.ts";
import { startApp } from "./pwa.ts";
import { Scene } from "./scene.ts";

const live = new Live(() => {
  drawn.key = "";
  show();
});
const scene = new Scene(false);

const asked = new URLSearchParams(location.search).get("date");
/** What the page shows. While `real` is true it follows the clock. */
const at = { ...live.clock(), real: true };
if (asked && isRealDate(asked) && toMs(asked) !== at.day) Object.assign(at, { day: toMs(asked), real: false });

/** When someone last moved the sun or changed the day, and what day it really was then. */
let touched = { when: Date.now(), today: live.clock().day };
/** How long a moved sun waits before the page goes back to the real time, so that nobody finds an old countdown later. */
const LEFT_ALONE = 6e4;

let drawn = { key: "", when: 0 };

function show(): void {
  if (at.real) Object.assign(at, live.clock());
  const { table, payload } = live, day = table.day(at.day), today = live.clock().day;
  const next = whatsNext(table, at.day, at.minutes, payload.site.quiet);
  showHeadline(at.day === today ? headline(table, next, at.day, at.minutes, at.real ? live.now() : undefined) : anotherDay(table, at.day));

  const key = `${today} ${at.day} ${next?.ahead} ${next?.i} ${next?.kind}`;
  if (key !== drawn.key) {
    setHtml($("below"), belowTheSky(table, payload.notices, today));
    showTimes(day, next);
    setText($("greg"), longDate(at.day));
    setText($("hijri"), hijriText(at.day, payload.site.hijriShift));
    document.querySelector(".hero")!.setAttribute("aria-label", at.day === today ? "Today" : longDate(at.day));
    $<HTMLButtonElement>("before").disabled = !(at.day > table.first);
    $<HTMLButtonElement>("after").disabled = !(at.day < table.last);
  }
  // The sun moves too slowly to redraw it every second.
  if (at.real && key === drawn.key && Date.now() - drawn.when < 5000) return;
  drawn = { key, when: Date.now() };
  $("now").hidden = at.real;
  setText($("now"), at.day === today ? "Back to now" : "Back to today");
  setText($("play"), playing ? "Pause" : "Play the day");
  const scrub = $<HTMLInputElement>("scrub");
  scrub.value = String(Math.round(at.minutes));
  scrub.setAttribute("aria-valuetext", time12(at.minutes, true));
  const sun = onPath(table, at.day, at.minutes);
  // There is no sun to drag for part of the night.
  $("drag").hidden = sun == null;
  scene.draw({ day, minutes: at.minutes, sun, column: markedColumn(next), doorsOpen: next?.kind !== "athan" });
}

/* ---------- moving through the day ---------- */

let frame = 0, playing = false;

const touch = (): void => void (touched = { when: Date.now(), today: live.clock().day });

function stop(): void {
  touch();
  playing = false;
  cancelAnimationFrame(frame);
}

/** Leaves the real time for a moment someone chose. */
function goTo(minutes: Minutes): void {
  touch();
  at.real = false;
  at.minutes = minutes;
  show();
}

/** Lets the sun travel back to the real time, and picks the clock up again on arrival. */
function glide(to: Minutes): void {
  stop();
  const from = at.minutes, begun = performance.now();
  const arrive = (): void => {
    at.real = true;
    drawn.when = 0;
    show();
  };
  if (stillness.matches) {
    at.minutes = to;
    return arrive();
  }
  const step = (t: number): void => {
    const u = Math.min(1, Math.max(0, (t - begun) / 1100)), eased = u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2;
    goTo(from + (to - from) * eased);
    if (u < 1) frame = requestAnimationFrame(step);
    else arrive();
  };
  frame = requestAnimationFrame(step);
}

function play(): void {
  const wasPlaying = playing;
  stop();
  if (wasPlaying) return show();
  const day = live.table.day(at.day), first = Math.max(0, day.at[0]! - 60), last = Math.min(1439, pathTimes(day)[1]);
  if (at.real || at.minutes >= last - 1 || at.minutes < first) at.minutes = first;
  playing = true;
  let before = performance.now();
  const step = (t: number): void => {
    const minutes = Math.min(last, at.minutes + (Math.max(0, t - before) / 1000) * ((last - first) / 36));
    before = t;
    if (minutes >= last) playing = false;
    goTo(minutes);
    if (playing) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

function backToNow(): void {
  const clock = live.clock(), glides = at.day === clock.day && !document.hidden;
  at.day = clock.day;
  address();
  if (glides) return glide(clock.minutes);
  stop();
  at.real = true;
  drawn.when = 0;
  show();
}

function stepDay(n: number): void {
  stop();
  at.day += n * DAY_MS;
  at.real = at.day === live.clock().day;
  drawn.when = 0;
  address();
  show();
}

function address(): void {
  history.replaceState(null, "", at.day === live.clock().day ? "/" : `/?date=${toDate(at.day)}`);
}

$("play").onclick = play;
$("now").onclick = backToNow;
$("before").onclick = () => stepDay(-1);
$("after").onclick = () => stepDay(1);
$("scrub").oninput = () => {
  stop();
  goTo(Number($<HTMLInputElement>("scrub").value));
};

/* Moving the sun by hand. Only the path and the sun on it can be taken hold of (#grab): all around them nothing happens,
   and the page scrolls. On the path itself a finger that goes up or down scrolls too, and only a sideways drag or a tap
   moves the sun. A tap on the sun does nothing, unless the day is playing: then it stops there. */
{
  const arc = $("arc");
  let held: { x: number; y: number; sun: boolean; place: number } | null = null, dragging = false, scrolled = -Infinity;
  let before = { real: at.real, minutes: at.minutes };
  const hold = (what: typeof held): void => {
    held = what;
    dragging = false;
    arc.classList.toggle("held", !!held);
  };
  arc.addEventListener("pointerdown", (e) => {
    hold(null);
    const on = e.target as Element, finger = e.pointerType !== "mouse";
    // A second finger is there to zoom the page, and a tap while the page still rolls is there to stop it.
    if (!on.matches("#grab > *") || !e.isPrimary || e.button || (finger && performance.now() - scrolled < 200)) return;
    const { left, top } = arc.getBoundingClientRect(), sun = on.matches("circle");
    hold({ x: e.clientX, y: e.clientY, sun, place: sun ? scene.sunX : scene.nearest(e.clientX - left, e.clientY - top) });
    arc.setPointerCapture(e.pointerId);
  });
  arc.addEventListener("pointermove", (e) => {
    if (!held || !e.isPrimary) return;
    if (!dragging) {
      const across = Math.abs(e.clientX - held.x), along = Math.abs(e.clientY - held.y), finger = e.pointerType !== "mouse";
      if (finger && along >= 8 && along >= across) return hold(null);
      if (across < (finger ? 8 : 3)) return;
      dragging = true;
      before = { real: at.real, minutes: at.minutes };
      stop();
      // It may have moved on by itself since it was touched.
      if (held.sun) held.place = scene.sunX;
    }
    goTo(scene.minutesAt(held.place + e.clientX - held.x));
  });
  arc.addEventListener("pointerup", (e) => {
    if (held && e.isPrimary && !dragging && (playing || !held.sun)) {
      stop();
      goTo(held.sun ? at.minutes : scene.minutesAt(held.place));
    }
    hold(null);
  });
  // The browser found out that the finger is scrolling or zooming after all, so what it has moved goes back.
  arc.addEventListener("pointercancel", () => {
    if (dragging) {
      Object.assign(at, before);
      drawn.when = 0;
      show();
    }
    hold(null);
  });
  addEventListener("scroll", () => (scrolled = performance.now()), { passive: true });
}

/* ---------- keeping up ---------- */

function layOut(): void {
  scene.measure();
  drawn.when = 0;
  show();
}
const sizes = new ResizeObserver(layOut);
for (const sel of [".hero", "#land", ".next", ".go"]) sizes.observe(document.querySelector(sel)!);
void document.fonts.ready.then(layOut);

setInterval(() => {
  const today = live.clock().day;
  // Another day that was chosen on purpose stays, until it becomes today.
  if (!at.real && !playing && Date.now() - touched.when > LEFT_ALONE && (at.day === today || at.day === touched.today)) backToNow();
  if (at.real) show();
}, 1000);

if (!stillness.matches) scene.animate(15);
live.follow(10);
startApp();
