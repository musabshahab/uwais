/** The sun's path over the town, with each prayer's column standing exactly under the sun at its time. */

import { COLUMNS, type Day } from "../shared/day.ts";
import { Warp } from "../shared/path.ts";
import { clamp, colourAt, gradient, hex, mix, paletteAt, rgb } from "../shared/sky.ts";
import { sunOf } from "../shared/sun.ts";
import { DAY_MS, time12, type Minutes } from "../shared/times.ts";
import { Clouds, type SkyFrame } from "./clouds.ts";
import { $ } from "./dom.ts";
import { dice, town } from "./town.ts";

interface Box { l: number; r: number; t: number; b: number }

interface Shape {
  w: number;
  /** Height of the sky, down to the land. */
  h: number;
  /** Centre of each column. */
  cx: number[];
  /** The strip of land above the times, where the path runs while the sun is down. */
  strip: number;
  /** How far down the words reach, as a share of the sky. The sky stays dark behind them. */
  words: number;
  /** How far the roofs of the town stand above the land. */
  roofs: number;
  /** Greatest height of the path. */
  rise: number;
  arcTop: number;
  /** Boxes the time beside the sun must not cover. */
  keep: Box[];
}

export interface Frame {
  day: Day;
  minutes: Minutes;
  /** The minute of its path the sun is at, or null while it is gone for the night. */
  sun: Minutes | null;
  /** The column to mark, or null for none. */
  column: number | null;
  /** The masjid's lights are brighter while people are coming to a jamaat. */
  doorsOpen: boolean;
}

export class Scene {
  /** Set while something else covers the page, so that the sky isn't painted for nothing. */
  covered = false;
  /** How far from the left the sun stands. */
  sunX = 0;
  private clouds: Clouds;
  private shape: Shape | null = null;
  private sky: SkyFrame | null = null;
  private warp: Warp | null = null;
  /** Points along the path as drawn. */
  private line: { x: number; y: number }[] = [];
  private pillarKey = "";
  private moonDay = NaN;

  private tv: boolean;

  constructor(tv: boolean) {
    this.tv = tv;
    this.clouds = new Clouds($<HTMLCanvasElement>("gl"), tv ? 640 : 1000);
    $("town").innerHTML = town();
  }

  /** Reads where everything landed. Needed once the page is laid out, and whenever that changes. */
  measure(): void {
    const box = (sel: string): DOMRect | null => document.querySelector(sel)?.getBoundingClientRect() ?? null;
    const hero = box(".hero")!, land = box("#land")!, next = box(".next")!, day = box(".day")!, go = box(".go");
    if (!hero.width) return;
    const { tv } = this, small = !tv && innerWidth <= 760;
    const h = land.top - hero.top;
    const goBottom = go && (small || innerWidth <= 1180) ? go.bottom : 0;
    const dayBottom = small ? 0 : day.bottom - (tv ? 0 : 40);
    const townHeight = hero.width < 900 ? 88 : (hero.width * 160) / 2200;
    const text = Math.max(next.bottom, goBottom, dayBottom) - hero.top, strip = parseFloat(getComputedStyle($("land")).paddingTop);
    this.shape = {
      w: hero.width,
      h,
      cx: COLUMNS.map((i) => {
        const r = column("hd", i).getBoundingClientRect();
        return r.left + r.width / 2 - hero.left;
      }),
      strip,
      words: clamp(text / h, 0.4, 0.86),
      roofs: townHeight * 0.45,
      // On a wide TV the words stand to either side, so the path may rise a little between them.
      // The sun must stay clear of them too, and is larger on a TV.
      rise: Math.max(90, h - text - (tv ? strip : 34)) * (tv && innerWidth > innerHeight ? 1.2 : 1),
      arcTop: box("#arc")!.top - hero.top,
      keep: [next, go, day].filter((r): r is DOMRect => !!r && r.width > 0)
        .map((r) => ({ l: r.left - hero.left - 6, r: r.right - hero.left + 6, t: r.top - hero.top - 6, b: r.bottom - hero.top + 6 })),
    };
    $("sky").style.height = `${h}px`;
    $("path").setAttribute("height", String(h + this.shape.strip));
    $("town").style.height = `${townHeight}px`;
    $("town").style.top = `${h - townHeight + 1}px`;
    this.stars();
    this.pillarKey = "";
  }

  private stars(): void {
    const { w, h } = this.shape!, canvas = $<HTMLCanvasElement>("stars"), ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    const c = canvas.getContext("2d")!, roll = dice(11);
    c.scale(ratio, ratio);
    for (let i = 0; i < (w * h) / 3600; i++) {
      const x = roll() * w, y = roll() ** 1.35 * h, size = 0.5 + roll() ** 6 * 1.1, bright = roll(), warm = roll() > 0.8;
      // None behind the menu.
      if (y < 60 && x > w * 0.4) continue;
      c.globalAlpha = (0.25 + bright * 0.6) * (1 - (y / h) * 0.75);
      c.fillStyle = warm ? "#ffe9cf" : "#eaf0ff";
      c.beginPath();
      c.arc(x, y, size, 0, 7);
      c.fill();
    }
  }

  draw({ day, minutes: m, sun: along, column: on, doorsOpen }: Frame): void {
    const root = document.documentElement.style, sun = sunOf(day), p = paletteAt(day, m, doorsOpen);
    for (const name of Object.keys(p.css)) root.setProperty(name, p.css[name]!);
    root.colorScheme = p.up ? "light" : "dark";
    const s = this.shape;
    if (!s) return;
    this.pillar(on);
    this.moon(day.ms, p.height);

    /* the path */
    const { tv } = this, phone = s.w < 700, margin = phone ? 18 : 28, warp = (this.warp = new Warp(day, s.cx, s.w, margin)), ink = rgb(p.ink);
    const y = (height: number): number => {
      const lift = 0.055 * s.rise * height, depth = s.strip - 16;
      return height >= 0 ? s.h - s.rise * Math.tanh(lift / s.rise) : s.h - depth * Math.tanh(lift / depth);
    };
    // The line itself runs from one edge of the page to the other.
    const reached = along ?? m, first = `M0 ${y(sun.height(warp.start)).toFixed(1)}`;
    let whole = first, gone = "";
    this.line = [];
    for (let q = warp.start; q <= warp.end + 1; q += 6) {
      const place = { x: warp.x(q), y: y(sun.height(q)) }, point = `L${place.x.toFixed(1)} ${place.y.toFixed(1)}`;
      this.line.push(place);
      whole += point;
      if (q <= reached) gone = (gone || first) + point;
    }
    whole += `H${s.w}`;
    if (reached > warp.end) gone = whole;
    const width = tv ? 4 : 2.5;
    const stems = [1, 2, 3, 4].map((i) => `<path d="M${s.cx[i]} ${y(sun.height(day.at[i]!))}V${s.h}" stroke="#fff" stroke-opacity=".5" stroke-width="1.5"/>`).join("");
    $("path").innerHTML = `${stems}<defs><clipPath id="clip-above"><rect width="${s.w}" height="${s.h}"/></clipPath><clipPath id="clip-below"><rect y="${s.h}" width="${s.w}" height="400"/></clipPath></defs>
<g fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" clip-path="url(#clip-above)"><path d="${whole}" stroke-dasharray="1 9" stroke-opacity=".9"/><path d="${gone}" stroke-opacity=".75"/></g>`;
    const dots = COLUMNS.map((i) => {
      const height = sun.height(day.at[i]!), top = y(height);
      const stem = i < 1 || i > 4 ? "" : `<path d="M${s.cx[i]} ${top + (tv ? 10 : 7)}V${s.h + s.strip - 6}" stroke="${ink}" stroke-opacity=".3" stroke-width="1.5" clip-path="url(#clip-below)"/>`;
      return `<circle cx="${s.cx[i]}" cy="${top}" r="${tv ? 8 : 5.5}" fill="${height < 0 ? ink : "#fff"}"/>${stem}`;
    }).join("");
    $("under").innerHTML = `<g fill="none" stroke="${ink}" stroke-width="${width}" stroke-linecap="round" clip-path="url(#clip-below)"><path d="${whole}" stroke-dasharray="1 9" stroke-opacity=".75"/><path d="${gone}" stroke-opacity=".5"/></g>${dots}`;

    /* the sun */
    const height = p.height, sx = (this.sunX = warp.x(reached)), sy = y(height), size = tv ? s.strip / 49 : phone ? 0.8 : 1;
    const disc = $("disc").style;
    disc.transform = `translate(${sx}px,${Math.min(sy, s.h + 60)}px) scale(${size})`;
    disc.opacity = along != null && height > -5 ? "1" : "0";
    const ring = $("ring");
    ring.style.transform = `translate(${sx}px,${sy - s.arcTop}px)`;
    // From the moment the roofs hide the sun a ring takes its place, so there is always something moving along the path.
    ring.classList.toggle("down", along != null && sy - 28 * size > s.h - s.roofs);
    if (!tv) {
      this.label(along == null ? null : m, sx, sy, height, phone);
      this.handles(whole, sx, sy, along == null ? 0 : 28 * size);
    }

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
  }

  /** The time beside the sun, moved below it when it would cover any words. */
  private label(m: Minutes | null, x: number, y: number, height: number, phone: boolean): void {
    const s = this.shape!, at = $("at");
    // Without words it doesn't show.
    at.textContent = m == null ? "" : time12(m, true);
    const w = at.offsetWidth, left = clamp(x - w / 2, 8, s.w - w - 8), down = height < -1.6;
    let top = down ? s.h - 40 : Math.min(y, s.h) - (phone ? 62 : 74);
    if (!down && s.keep.some((k) => left < k.r && left + w > k.l && top < k.b && top + 34 > k.t)) top = Math.min(y + (phone ? 28 : 36), s.h - 40);
    at.style.transform = `translate(${left}px,${top - s.arcTop}px)`;
  }

  private pillar(on: number | null): void {
    const key = String(on);
    if (key === this.pillarKey) return;
    this.pillarKey = key;
    const pillar = $("pillar");
    pillar.hidden = on == null;
    if (on == null) return;
    const land = $("land").getBoundingClientRect(), top = column("hd", on).getBoundingClientRect(), bottom = column("ja", on).getBoundingClientRect();
    pillar.style.width = `${top.width}px`;
    pillar.style.height = `${bottom.bottom - top.top}px`;
    pillar.style.transform = `translate(${top.left - land.left}px,${top.top - land.top}px)`;
  }

  private moon(ms: number, height: number): void {
    const svg = $<SVGElement>("moon");
    svg.style.opacity = String(0.42 + 0.58 * clamp((2 - height) / 7, 0, 1));
    if (ms === this.moonDay) return;
    this.moonDay = ms;
    const age = ((ms / DAY_MS + 0.5 + 2440587.5 - 2451550.1) / 29.530588853) % 1;
    const waning = age > 0.5, q = waning ? 1 - age : age, rx = 30 * Math.abs(Math.cos(2 * Math.PI * q));
    const lit = `<path transform="scale(${waning ? -1 : 1} 1)" d="M0-30A30 30 0 0 1 0 30A${rx} 30 0 0 ${q < 0.25 ? 0 : 1} 0-30Z" fill="#fbf6e6"/>`;
    svg.innerHTML = `<clipPath id="clip-moon">${lit}</clipPath>${lit}<g fill="#c9c3b4" opacity=".45" clip-path="url(#clip-moon)"><circle cx="4" cy="-11" r="8"/><circle cx="13" cy="5" r="6"/><circle cx="1" cy="11" r="5"/><circle cx="15" cy="-10" r="4"/></g>`;
  }

  /** Lays what can be taken hold of over the path and the sun. The same two shapes stay, because a finger may be on one. */
  private handles(path: string, x: number, y: number, r: number): void {
    const [line, disc] = $("grab").children, up = `translate(0 ${-this.shape!.arcTop})`;
    for (const [name, value] of Object.entries({ d: path, transform: up })) line!.setAttribute(name, value);
    for (const [name, value] of Object.entries({ cx: x, cy: y, r, transform: up })) disc!.setAttribute(name, String(value));
  }

  /** The minute of the day whose sun stands at this distance from the left. */
  minutesAt(x: number): Minutes {
    return this.warp?.minutes(x) ?? 0;
  }

  /** How far from the left the sun stands at the place on its path nearest to a point of the arc. */
  nearest(x: number, y: number): number {
    const far = (p: { x: number; y: number }): number => Math.hypot(p.x - x, p.y - this.shape!.arcTop - y);
    return this.line.reduce((best, p) => (far(p) < far(best) ? p : best)).x;
  }

  /** Keeps the clouds moving while the sky is on screen. */
  animate(framesPerSecond: number): void {
    let last = 0;
    const step = (t: number): void => {
      requestAnimationFrame(step);
      if (document.hidden || this.covered || t - last < 1000 / framesPerSecond || scrollY > (this.shape?.h ?? 0)) return;
      this.clouds.move(Math.min(1, (t - last) / 1000));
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
