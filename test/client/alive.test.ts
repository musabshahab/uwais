import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { Alive } from "../../src/client/alive.ts";
import { dice } from "../../src/client/town.ts";
import { plan } from "../../src/shared/check.ts";
import { Timetable } from "../../src/shared/day.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { paletteAt } from "../../src/shared/sky.ts";
import { pack, toMs } from "../../src/shared/times.ts";

/* The sky over Today, without a browser: a pen that only notes where it was, and a clock that runs as fast as it can. */

type Box = [left: number, top: number, right: number, bottom: number];

/** The words over the sky as they stand on real screens, from the logo to the arrows for the days, and on upright phones the times. */
const SCREENS: Record<string, { w: number; h: number; town: number; words: Box[] }> = {
  "a small phone": { w: 320, h: 642, town: 88, words: [[16, 6, 186, 50], [203, 17, 243, 39], [260, 17, 306, 39], [16, 136, 219, 192], [16, 178, 236, 234], [16, 236, 236, 258], [16, 270, 122, 314], [16, 67, 164, 133], [264, 80, 304, 120], [170, 78, 214, 122], [214, 78, 258, 122], [8, 270, 312, 544]] },
  "a phone": { w: 390, h: 660, town: 88, words: [[17, 6, 218, 50], [254, 16, 300, 40], [321, 16, 373, 40], [17, 118, 265, 186], [17, 168, 285, 236], [17, 238, 285, 265], [17, 276, 123, 320], [17, 70, 233, 115], [333, 73, 373, 113], [239, 71, 283, 115], [283, 71, 327, 115], [8, 276, 382, 562]] },
  "a tall phone": { w: 390, h: 830, town: 88, words: [[17, 6, 218, 50], [254, 16, 300, 40], [321, 16, 373, 40], [17, 122, 265, 190], [17, 172, 285, 240], [17, 244, 285, 271], [17, 283, 123, 327], [17, 74, 233, 119], [333, 77, 373, 117], [239, 75, 283, 119], [283, 75, 327, 119], [8, 283, 382, 641]] },
  "a phone on its side": { w: 844, h: 296, town: 88, words: [[37, 6, 261, 50], [678, 16, 723, 40], [755, 16, 807, 40], [37, 48, 250, 107], [37, 92, 270, 151], [37, 149, 397, 176], [515, 61, 727, 113], [745, 56, 807, 118], [628, 118, 726, 162], [730, 118, 817, 162]] },
  "a computer": { w: 1440, h: 621, town: 104.7, words: [[63, 6, 287, 50], [1241, 16, 1287, 40], [1325, 16, 1377, 40], [63, 41, 486, 158], [63, 128, 526, 245], [63, 236, 423, 263], [1085, 61, 1297, 113], [1315, 56, 1377, 118], [1198, 118, 1296, 162], [1300, 118, 1387, 162]] },
};

const { rows } = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches);
const table = new Timetable({ days: rows.map(pack) });

/** Where the pen was since the last look, in the sky's own pixels. */
let drawn: [x: number, y: number][] = [];

function pen(): CanvasRenderingContext2D {
  let inside = false, place: [x: number, y: number] = [0, 0];
  const at = (x: number, y: number): unknown => inside || drawn.push([x, y]);
  // Birds and planes are moved into place first, and then drawn around that place.
  const does: Record<string, unknown> = {
    moveTo: at, lineTo: at, transform: (_a: number, _b: number, _c: number, _d: number, x: number, y: number) => (at(x, y), (inside = true)), restore: () => (inside = false),
    // A starling is a picture, put down around its own place.
    setTransform: (_a: number, _b: number, _c: number, _d: number, x: number, y: number) => (place = [x, y]), drawImage: () => at(...place),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
  };
  return new Proxy(does, { get: (all, key: string) => all[key] ?? (() => {}), set: () => true }) as unknown as CanvasRenderingContext2D;
}

/** Stands in for the page: it only knows where its words are. */
function page(words: Box[]): { document: Document & { hidden: boolean }; canvas: HTMLCanvasElement; twinkles: HTMLElement; turn: () => void } {
  const rect = ([left, top, right, bottom]: Box): unknown => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const none = { getBoundingClientRect: () => rect([0, 0, 0, 0]) }, inner = pen();
  const heard: (() => void)[] = [];
  const document = {
    hidden: false,
    addEventListener: (_: string, f: () => void) => heard.push(f),
    // The sheet with the starlings' pictures. What is drawn there is not in the sky yet.
    createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }),
    querySelectorAll: () => words.map((box) => ({ box, matches: () => false })),
    createRange: () => ({ selectNodeContents(e: { box: Box }) { this.box = e.box; }, box: [0, 0, 0, 0] as Box, getBoundingClientRect() { return rect(this.box); } }),
  } as unknown as Document & { hidden: boolean };
  return {
    document, turn: () => heard.forEach((f) => f()), twinkles: { hidden: true, children: [], innerHTML: "" } as unknown as HTMLElement,
    canvas: { ...none, width: 0, height: 0, getContext: () => inner } as unknown as HTMLCanvasElement,
  };
}

/** Someone opens Today at a moment, on one of the screens. */
function visit(date: string, minutes: number, screen = "a phone"): { alive: Alive; there: () => string[]; see: (date: string, minutes: number, taller?: number) => void } & ReturnType<typeof page> {
  const { w, h, town, words } = SCREENS[screen]!, here = page(words);
  vi.stubGlobal("document", here.document);
  const alive = new Alive(here.canvas, here.twinkles);
  const see = (date: string, minutes: number, taller = 0): void => alive.see(w, h + taller, town, paletteAt(table.day(toMs(date)), minutes, true), new Date(toMs(date)).getUTCMonth());
  alive.start();
  see(date, minutes);
  return { ...here, alive, see, there: () => alive["passing"].map((p) => p.constructor.name) };
}

/** What passed in some minutes, with the seconds at which it came and went. */
function wait(minutes: number, there: () => string[]): { what: string; from: number; to: number }[] {
  const seen: { what: string; from: number; to: number }[] = [];
  let before: string[] = [];
  for (let s = 0; s < minutes * 60; s += 0.25) {
    vi.advanceTimersByTime(250);
    const now = there();
    if (now[0] && now[0] !== before[0]) seen.push({ what: now[0], from: s, to: s });
    if (now[0]) seen.at(-1)!.to = s;
    // Two shooting stars may fall together. By day nothing shares the sky.
    if (now[0] !== "Star") expect(now.length, now.join(" and ")).toBeLessThan(2);
    before = now;
  }
  return seen;
}

const pauses = (seen: { from: number; to: number }[]): number[] => seen.slice(1).map((s, i) => s.from - seen[i]!.to);

beforeEach(() => {
  vi.useFakeTimers();
  // As slow as a frame may be before the sky slows down with it, so that there are fewer to go through.
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 50));
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("scrollY", 0);
  // Chance is the same on every run.
  vi.spyOn(Math, "random").mockImplementation(dice(7));
  drawn = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NIGHT = ["2027-01-14", 1290] as const, NOON = ["2027-01-14", 720] as const;

test("at night a shooting star falls soon after a visit, and then again at random", () => {
  const seen = wait(30, visit(...NIGHT).there), gaps = pauses(seen);
  expect(seen[0]!.from).toBeLessThan(2.5);
  expect(new Set(seen.map((s) => s.what))).toEqual(new Set(["Star"]));
  // Too short a look at one made them seem unnatural.
  for (const { from, to } of seen.slice(0, -1)) expect(to - from).toBeGreaterThan(2.5);
  expect(Math.min(...gaps)).toBeGreaterThan(7);
  expect(Math.max(...gaps)).toBeLessThan(37);
  expect(new Set(gaps.map(Math.round)).size).toBeGreaterThan(8);
});

test("by day birds or a plane come soon after a visit, and then again at random, never both at once", () => {
  const seen = wait(60, visit(...NOON).there), gaps = pauses(seen);
  expect(seen[0]!.from).toBeLessThan(2.5);
  expect(new Set(seen.map((s) => s.what))).toEqual(new Set(["Flock", "Plane"]));
  for (const what of ["Flock", "Plane"]) expect(seen.filter((s) => s.what === what).length).toBeGreaterThan(seen.length / 4);
  expect(Math.min(...gaps)).toBeGreaterThan(19);
  expect(Math.max(...gaps)).toBeLessThan(76);
  expect(new Set(gaps.map(Math.round)).size).toBeGreaterThan(8);
});

test("around Maghrib the birds are starlings, but only in winter", { timeout: 30_000 }, () => {
  const near = (date: string): Set<string> => new Set(wait(10, visit(date, table.day(toMs(date)).begins[4]! - 8).there).map((s) => s.what));
  expect(near("2027-01-14")).toEqual(new Set(["Starlings", "Plane"]));
  expect(near("2027-06-14")).toEqual(new Set(["Flock", "Plane"]));
});

test("coming back to the page after a while is a new visit", () => {
  const { document, turn, there } = visit(...NIGHT);
  wait(0.1, there);
  document.hidden = true;
  turn();
  expect(wait(5, there)).toEqual([]);
  document.hidden = false;
  turn();
  expect(wait(0.1, there)[0]!.from).toBeLessThan(2.5);
});

test("a plane from the afternoon is gone for someone who comes back at night", () => {
  const { alive, document, turn, there, see } = visit(...NOON);
  alive.send("plane");
  document.hidden = true;
  turn();
  vi.advanceTimersByTime(3_600_000);
  document.hidden = false;
  turn();
  see(...NIGHT);
  expect(new Set(wait(1, there).map((s) => s.what))).toEqual(new Set(["Star"]));
});

test("going to another day keeps what passes, unless it is suddenly night there", () => {
  const { alive, there, see } = visit("2027-06-14", 1200);
  alive.send("plane");
  // The way back to today can make the sky a little higher.
  see("2027-06-15", 1200, 58);
  expect(there()).toEqual(["Plane"]);
  see("2027-01-14", 1200);
  expect(there()).toEqual([]);
  expect(wait(0.1, there)[0]).toMatchObject({ what: "Star" });
});

test("zooming in the browser starts again at the new scale, although the canvas keeps its size", () => {
  const { alive, canvas, there } = visit(...NOON, "a computer"), { w, h, town } = SCREENS["a computer"]!, wide = canvas.width, scale = vi.fn();
  alive.send("plane");
  alive["c"] = { setTransform: scale } as unknown as CanvasRenderingContext2D;
  vi.stubGlobal("devicePixelRatio", 2);
  alive.see(w / 2, h / 2, town, paletteAt(table.day(toMs(NOON[0])), NOON[1], true), 0);
  expect(canvas.width).toBe(wide);
  expect(scale).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
  expect(there()).toEqual([]);
});

test("there is something to see at every minute of the year’s shortest and longest days", () => {
  for (const date of ["2026-12-24", "2027-03-20", "2027-06-21"]) {
    const { alive, see } = visit(date, 0);
    for (let m = 0; m < 1440; m += 5) {
      see(date, m);
      expect(alive["kinds"].length, `${date} at ${m} minutes`).toBeGreaterThan(0);
    }
  }
});

describe("nothing that passes touches the words", () => {
  for (const [screen, { w, h, words }] of Object.entries(SCREENS)) {
    test(`on ${screen}`, { timeout: 30_000 }, () => {
      for (const [kind, minutes, times] of [["star", 1290, 30], ["birds", 720, 6], ["plane", 720, 3], ["starlings", 962, 1]] as const) {
        const { alive, there } = visit("2027-01-14", minutes, screen);
        let all = 0;
        for (let i = 0; i < times; i++) {
          alive["passing"] = [];
          alive.send(kind);
          expect(there(), `${kind} ${i} found a way`).not.toEqual([]);
          for (let on = 0; there().length && on < 120; on += 0.05) {
            drawn = [];
            alive["draw"](0.05);
            const inSky = drawn.filter(([x, y]) => x >= 0 && x <= w && y <= h);
            all += inSky.length;
            const hit = inSky.find(([x, y]) => words.some(([l, t, r, b]) => x > l && x < r && y > t && y < b));
            if (hit) expect.fail(`${kind} ${i} was at ${hit.map(Math.round)} after ${on.toFixed(1)} seconds`);
          }
        }
        expect(all, `${kind} was drawn`).toBeGreaterThan(100);
      }
    });
  }
});
