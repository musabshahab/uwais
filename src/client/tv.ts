import { isShowing } from "../shared/below.ts";
import { whatsNext } from "../shared/day.ts";
import { changeLines, comingChanges } from "../shared/coming.ts";
import { longDate, time12 } from "../shared/times.ts";
import { headline, hijriText, jumuahAhead } from "../shared/words.ts";
import { markedColumn, showHeadline, showJumuah, showTimes } from "./board.ts";
import { $, setHtml, setText, stillness } from "./dom.ts";
import { Live } from "./live.ts";
import { startApp } from "./pwa.ts";
import { Scene } from "./scene.ts";

// This page runs for months on browsers from 2020, so it uses nothing newer than Chromium 68 knows:
// no flatMap, at(), Object.fromEntries or replaceAll, here or in the shared code it calls.

const live = new Live((newBuild) => {
  if (newBuild) reloadWhenIdle = true;
  drawn.key = "";
});
const scene = new Scene(true);

let drawn = { key: "", when: 0 };
let reloadWhenIdle = false;

function show(): void {
  if (scene.covered) return;
  const { table, payload } = live, { day: ms, minutes } = live.clock(), day = table.day(ms);
  const next = whatsNext(table, ms, minutes, payload.site.quiet), silent = next?.kind === "now";

  setHtml($("clock"), `${time12(minutes)}<small>${minutes < 720 ? "am" : "pm"}</small>`);
  showHeadline(headline(table, next, ms, minutes, live.now()));
  document.body.classList.toggle("hush", silent);
  if (next && silent) setText($("quiet"), next.name + (next.jumuah ? "" : " Jama’ah"));

  const key = `${ms} ${next?.ahead} ${next?.i} ${next?.kind}`;
  if (key !== drawn.key) {
    showTimes(day, next);
    if (showJumuah(jumuahAhead(table, ms))) scene.measure();
    setText($("greg"), longDate(ms));
    setText($("hijri"), hijriText(ms, payload.site.hijriShift));
  }
  if (key === drawn.key && Date.now() - drawn.when < 10_000) return;
  drawn = { key, when: Date.now() };
  scene.draw({ day, minutes, column: markedColumn(next), doorsOpen: next?.kind !== "athan" });
  // A new version of the site is taken up between prayers, never as people are gathering, and is tried for
  // once a minute at most, in case its files can't be fetched yet.
  if (reloadWhenIdle && performance.now() > 6e4 && !silent && (!next || next.kind !== "jamaat" || next.at - minutes > 10 || next.ahead > 0)) location.reload();
}

/* ---------- the line along the bottom, on days with something to tell ---------- */

function lines(): string[] {
  const { table, payload } = live, today = live.clock().day;
  return [
    ...changeLines(comingChanges(table, today)),
    ...payload.notices.filter((n) => isShowing(n, today)).map((n) => n.tv || n.title),
  ];
}

/** What is still to come of the lines, in pieces that fit across the screen. */
let queue: string[] = [];
let turn = 0;
function nextLine(): void {
  const ticker = $("ticker");
  if (!queue.length) {
    const all = lines();
    queue = fitting(all[turn++ % Math.max(1, all.length)] ?? "", ticker);
  }
  const line = queue.shift()!;
  if (ticker.textContent === line) return;
  ticker.style.opacity = "0";
  setTimeout(() => {
    setText(ticker, line);
    ticker.style.opacity = "1";
  }, stillness.matches || !ticker.textContent ? 0 : 800);
}

/** Cuts a line that is too long into pieces, which take turns. Each piece of "From Sunday 28 March: …" says the day again. */
function fitting(line: string, ticker: HTMLElement): string[] {
  const c = document.createElement("canvas").getContext("2d")!, { fontWeight, fontSize, fontFamily, whiteSpace } = getComputedStyle(ticker);
  c.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  // An upright TV is narrow and has room for two rows.
  const rows = whiteSpace === "nowrap" ? 1 : 2;
  const fits = (text: string): boolean => {
    let n = 1, row = "";
    for (const word of text.split(" ")) {
      const longer = row ? `${row} ${word}` : word;
      if (c.measureText(longer).width < ticker.clientWidth) row = longer;
      else {
        n++;
        row = word;
      }
    }
    return n <= rows;
  };
  if (fits(line)) return [line];
  const [, start = "", rest = line] = /^(From [^:]{1,30}: )(.+)$/.exec(line) ?? [];
  // An announcement can start like that too, and go on without a comma.
  const gap = start && rest.split(", ").every((part) => fits(start + part)) ? ", " : " ";
  const pieces: string[] = [];
  let piece = "";
  for (const part of rest.split(gap)) {
    const longer = piece ? piece + gap + part : start + part;
    if (piece && !fits(longer)) {
      pieces.push(piece);
      piece = start + part;
    } else piece = longer;
  }
  return [...pieces, piece];
}

/* ---------- the screen itself ---------- */

function layOut(): void {
  // An upright screen that is nearly square is too low for the usual sizes.
  const u = innerWidth >= innerHeight ? Math.min(innerWidth / 100, (innerHeight * 1.7778) / 100) : Math.min(innerWidth * 0.0172, innerHeight * 0.0112);
  document.documentElement.style.setProperty("--u", `${u}px`);
  // The buttons stand over the houses, where they hide no times.
  document.documentElement.style.setProperty("--over-land", `${$("land").offsetHeight + 12}px`);
  scene.measure();
  drawn.when = 0;
  show();
}

let hide = 0;
/** The buttons and the pointer show while someone is using a remote or a mouse. */
function wake(): void {
  document.body.classList.add("show");
  clearTimeout(hide);
  hide = window.setTimeout(() => document.body.classList.remove("show"), 3500);
}
for (const type of ["pointermove", "pointerdown", "keydown"]) addEventListener(type, wake);

/**
 * A page that loads again falls out of full screen, and this one loads again for every new version of the site.
 * So the page that fills the screen stays as it is and shows this same page in a frame, and only the frame loads again.
 */
const frame = document.createElement("iframe");
frame.src = "/tv";
frame.title = "Prayer times";

/** Browsers before 2019 have the same things under older names. */
interface OldDocument { webkitFullscreenElement?: Element | null; webkitExitFullscreen?(): void }
interface OldElement { webkitRequestFullscreen?(): void }
const outer = (parent === window ? document : parent.document) as Document & OldDocument;
const isFull = (): boolean => !!(outer.fullscreenElement ?? outer.webkitFullscreenElement);

$("full").onclick = async () => {
  try {
    if (isFull()) return void (await (outer.exitFullscreen ? outer.exitFullscreen() : outer.webkitExitFullscreen!()));
    const page = document.documentElement as HTMLElement & OldElement;
    await (page.requestFullscreen ? page.requestFullscreen() : page.webkitRequestFullscreen!());
  } catch {
    setText($("full"), "Full screen is blocked here");
  }
};

if (outer === document) {
  const change = (): void => {
    scene.covered = isFull();
    if (scene.covered) {
      document.body.appendChild(frame);
      // So that the keys of a remote reach the buttons in the frame.
      frame.focus();
    } else {
      frame.remove();
      drawn.when = 0;
      show();
    }
  };
  for (const type of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(type, change);
} else {
  setText($("full"), "Leave full screen");
  document.querySelector<HTMLAnchorElement>("#tvbar a")!.target = "_top";
}

/** Stops the screen from sleeping, on browsers that allow it. */
async function stayAwake(): Promise<void> {
  if (document.hidden || !("wakeLock" in navigator)) return;
  await navigator.wakeLock.request("screen").catch(() => undefined);
}
document.addEventListener("visibilitychange", () => void stayAwake());

const sizes = new ResizeObserver(layOut);
for (const sel of [".hero", "#land", ".next"]) sizes.observe(document.querySelector(sel)!);
addEventListener("resize", layOut);
void document.fonts.ready.then(layOut);

setInterval(show, 1000);
// The lines are measured, so the first one waits for the font, or goes without it when it can't be fetched.
const tell = (): void => {
  nextLine();
  setInterval(nextLine, 12_000);
};
void document.fonts.load('500 20px "Ysabeau Office"').then(tell, tell);
if (!stillness.matches) scene.animate(4);
void stayAwake();
live.follow(5);
startApp();
