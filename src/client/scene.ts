/** The sky over the town. The sun comes up on the left and goes down on the right, on an arc as big as the day is long. */

import type { Day } from "../shared/day.ts";
import { litMoon } from "../shared/moon.ts";
import { onArc, sizeOfArc } from "../shared/path.ts";
import { clamp, colourAt, gradient, hex, mix, paletteAt } from "../shared/sky.ts";
import type { Minutes } from "../shared/times.ts";
import type { Alive } from "./alive.ts";
import { Clouds, type SkyFrame } from "./clouds.ts";
import { $ } from "./dom.ts";
import { dice, hillsAt, town } from "./town.ts";

interface Shape {
  w: number;
  /** Height of the sky, down to the land. */
  h: number;
  /** How far down the words reach, as a share of the sky. The sky stays dark behind them. */
  words: number;
  /** How high the town stands, to the tip of the minaret. */
  town: number;
  /** Half the width of the sun. */
  sun: number;
  /** The highest its middle may go and still be clear of the words. */
  top: number;
}

export interface Frame {
  day: Day;
  minutes: Minutes;
  /** The column to mark, or null for none. */
  column: number | null;
  /** The masjid's lights are brighter while people are coming to a jamaat. */
  doorsOpen: boolean;
}

type Lines = [left: number, right: number, top: number, bottom: number][];

/** Half the width of the sun as it is in the style sheet. */
const SUN = 28;

const between = (a: number, b: number, t: number): number => a + (b - a) * t;

export class Scene {
  /** Set while something else covers the page, so that the sky isn't painted for nothing. */
  covered = false;
  private clouds: Clouds;
  private shape: Shape | null = null;
  private sky: SkyFrame | null = null;
  private pillarKey = "";
  private starsKey = "";
  private moonDay = NaN;

  private tv: boolean;
  /** What passes through the sky. Not on the TV, where people pray in front of it. */
  private alive: Alive | null;

  constructor(tv: boolean, alive: Alive | null = null) {
    this.tv = tv;
    this.alive = alive;
    this.clouds = new Clouds($<HTMLCanvasElement>("gl"), tv ? 640 : 1000);
    $("town").innerHTML = town();
  }

  /** Reads where everything landed. Needed once the page is laid out, and whenever that changes. */
  measure(): void {
    const box = (sel: string): DOMRect | null => document.querySelector(sel)?.getBoundingClientRect() ?? null;
    const hero = box(".hero")!, land = box("#land")!, next = box(".next")!, day = box(".day")!, back = box(".acts");
    if (!hero.width) return;
    const { tv } = this, small = !tv && innerWidth <= 760;
    // On a phone the times stand in the sky, which then goes down to a strip of ground at the foot of the screen: see site.css.
    const ground = parseFloat(getComputedStyle(document.querySelector(".hero")!).getPropertyValue("--ground")), inSky = ground >= 0;
    const h = inSky ? hero.height - ground : land.top - hero.top;
    // On a phone the date stands above the headline. What doesn’t count is -Infinity and not 0, because the page may be scrolled.
    const dayBottom = small ? -Infinity : day.bottom - (tv ? 0 : 40), backBottom = back?.height ? back.bottom : -Infinity;
    const townHeight = hero.width < 900 ? 88 : (hero.width * 160) / 2200;
    const text = Math.max(next.bottom, backBottom, dayBottom, inSky ? land.bottom : -Infinity) - hero.top;
    const wide = tv && hero.width > hero.height, usual = SUN * (wide ? Math.min(hero.width, hero.height * 1.78) / 1400 : tv ? hero.width / 800 : small ? 0.86 : 1);
    // On an upright TV that is nearly square there is little sky under the words, and the sun is smaller so that it fits there:
    // from a radius below the hills it goes up by at least 1.7, and its middle stays 1.5 away from the words. See draw().
    const sun = tv ? Math.max(12, Math.min(usual, (h - text - townHeight * 0.6) / 2.2)) : usual;
    this.shape = {
      w: hero.width,
      h,
      words: clamp(text / h, 0.4, 0.86),
      town: townHeight,
      sun,
      top: text + sun * 1.5,
    };
    $("sky").style.height = `${h}px`;
    $("town").style.height = `${townHeight}px`;
    $("town").style.top = `${h - townHeight + 1}px`;
    this.starsKey = this.pillarKey = "";
  }

  /** Where the words over the sky are, as left, right, top and bottom of every line. Hidden ones are nowhere. The times are one block, which only stands in the sky on phones. */
  private wordsAt(): Lines {
    const hero = document.querySelector(".hero")!.getBoundingClientRect(), range = document.createRange();
    return Array.from(document.querySelectorAll(".bar a, .clock, h1 span, #when, #back, #share, .day p, #moon, .step button, #times"), (el) => {
      range.selectNodeContents(el);
      const r = (el.matches("p, span") ? range : el).getBoundingClientRect(), left = r.left - hero.left, right = r.right - hero.left;
      // The countdown gets shorter and longer all day, so it has the room of its longest line.
      const wide = el.id === "until" ? r.height * 6.2 : 0, toRight = wide > 0 && getComputedStyle(el).textAlign === "right";
      return [toRight ? Math.min(left, right - wide) : left, toRight ? right : Math.max(right, left + wide), r.top - hero.top, r.bottom - hero.top].map(Math.round) as Lines[number];
    }).filter(([left, right]) => right > left);
  }

  /** Draws the stars, and again when other words stand in front of them. */
  private stars(): void {
    const words = this.wordsAt(), key = String(words);
    if (key === this.starsKey) return;
    this.starsKey = key;
    const { w, h } = this.shape!, canvas = $<HTMLCanvasElement>("stars"), ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    const c = canvas.getContext("2d")!, roll = dice(11);
    c.scale(ratio, ratio);
    for (let i = 0; i < (w * h) / 3600; i++) {
      const x = roll() * w, y = roll() ** 1.35 * h, size = 0.5 + roll() ** 6 * 1.1, bright = roll(), warm = roll() > 0.8;
      // None behind the words, where a star looks like a full stop.
      if (words.some(([left, right, top, bottom]) => x > left - 8 && x < right + 8 && y > top - 4 && y < bottom + 4)) continue;
      c.globalAlpha = (0.25 + bright * 0.6) * (1 - (y / h) * 0.75);
      c.fillStyle = warm ? "#ffe9cf" : "#eaf0ff";
      c.beginPath();
      c.arc(x, y, size, 0, 7);
      c.fill();
    }
  }

  draw({ day, minutes: m, column: on, doorsOpen }: Frame): void {
    const root = document.documentElement.style, p = paletteAt(day, m, doorsOpen);
    for (const name of Object.keys(p.css)) root.setProperty(name, p.css[name]!);
    root.colorScheme = p.up ? "light" : "dark";
    const s = this.shape;
    if (!s) return;
    this.pillar(on);
    this.moon(day.ms, p.height);
    if (Number(p.css["--night"]) > 0) this.stars();

    /* the sun */
    const { across, up } = onArc(day, m), size = sizeOfArc(day), height = p.height;
    // In winter the sun comes up a little further in and stays low. In summer it goes from near one edge to near the other, up to the words.
    const inset = Math.max(s.sun * 1.3, s.w * between(0.13, 0.065, size)), sx = between(inset, s.w - inset, across);
    // At sunrise and at Maghrib its upper edge is just at the top of the hills.
    const [rising, setting] = [inset, s.w - inset].map((x) => s.h - hillsAt(x, s.w, s.town) + s.sun) as [number, number], from = between(rising, setting, across);
    // Where there is little sky it still comes clear of the hills, in winter too.
    const sy = from - Math.max(s.sun * 1.7, (from - s.top) * between(0.5, 1, size)) * up;
    const disc = $("disc").style;
    disc.transform = `translate(${sx}px,${Math.min(sy, s.h + s.sun * 2)}px) scale(${s.sun / SUN})`;
    disc.opacity = height > -5 ? "1" : "0";

    /* the sky behind it all */
    const f = s.words, evening = p.evening;
    this.sky = {
      stops: p.stops,
      at: [0, f, f + (1 - f) * 0.34, f + (1 - f) * 0.7, 1],
      x: sx,
      y: Math.min(sy, s.h + 30),
      glow: colourAt([[-14, hex(evening ? "#c0507a" : "#8f86c8")], [-4, hex(evening ? "#ff7a4a" : "#ffb0a0")], [2, hex(evening ? "#ffb35c" : "#ffd3a2")], [12, hex("#ffeec4")]], height),
      sun: clamp((height + 4) / 6, 0, 1) * (height > 14 ? 0.75 : 0.9),
      horizon: clamp((height + 15) / 11, 0, 1) * clamp((16 - height) / 14, 0, 1) * 0.5,
      cloud: 0.35 + 0.65 * clamp((height + 12) / 10, 0, 1),
      lit: mix(p.stops[4]!, [255, 255, 255], clamp((height + 4) / 20, 0, 0.55)),
      shade: mix(p.stops[2]!, p.stops[3]!, 0.35),
    };
    $("sky").style.background = gradient(this.sky.stops, this.sky.at);
    this.paint();
    this.alive?.see(s.w, s.h, s.town, p, new Date(day.ms).getUTCMonth());
  }

  private pillar(on: number | null): void {
    const key = String(on);
    if (key === this.pillarKey) return;
    this.pillarKey = key;
    const pillar = $("pillar");
    pillar.hidden = on == null;
    if (on == null) return;
    const land = $("land").getBoundingClientRect(), top = column("hd", on).getBoundingClientRect(), bottom = column("ja", on).getBoundingClientRect();
    // In a column the three stand under each other, and on a phone beside each other.
    pillar.style.width = `${bottom.right - top.left}px`;
    pillar.style.height = `${bottom.bottom - top.top}px`;
    pillar.style.transform = `translate(${top.left - land.left}px,${top.top - land.top}px)`;
  }

  private moon(ms: number, height: number): void {
    const svg = $<SVGElement>("moon");
    svg.style.opacity = String(0.42 + 0.58 * clamp((2 - height) / 7, 0, 1));
    if (ms === this.moonDay) return;
    this.moonDay = ms;
    const lit = `<path d="${litMoon(ms, 30)}" fill="#fbf6e6"/>`;
    svg.innerHTML = `<clipPath id="clip-moon">${lit}</clipPath>${lit}<g fill="#c9c3b4" opacity=".45" clip-path="url(#clip-moon)"><circle cx="4" cy="-11" r="8"/><circle cx="13" cy="5" r="6"/><circle cx="1" cy="11" r="5"/><circle cx="15" cy="-10" r="4"/></g>`;
  }

  /** Keeps the clouds moving while the sky is on screen. */
  animate(framesPerSecond: number): void {
    let last = 0;
    const step = (t: number): void => {
      requestAnimationFrame(step);
      if (document.hidden || this.covered || t - last < 1000 / framesPerSecond || scrollY > (this.shape?.h ?? 0)) return;
      this.clouds.move(Math.min(1, (t - last) / 1000) * (this.alive ? 2 : 1));
      last = t;
      this.paint();
    };
    requestAnimationFrame(step);
  }

  private paint(): void {
    if (this.sky && this.shape) this.clouds.paint(this.sky, this.shape.w, this.shape.h);
  }
}

export const column = (kind: "hd" | "be" | "ja", i: number): HTMLElement => document.querySelector<HTMLElement>(`#times .${kind}[data-i="${i}"]`)!;
