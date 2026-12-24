/**
 * What passes through the sky over Today: shooting stars at night, and birds or a plane by day, one at a time.
 * Something passes soon after a visitor arrives, and then again after a pause that is never the same.
 * It all keeps clear of the words. The TV has none of it.
 */

import { clamp, mix, type Palette, type Rgb } from "../shared/sky.ts";
import { dice } from "./town.ts";

interface Box { l: number; r: number; t: number; b: number }

interface Air {
  /** The sky, in CSS pixels, down to the land. */
  w: number;
  h: number;
  /** The words and buttons over the sky. */
  words: Box[];
  /** Where the roofs begin. */
  floor: number;
  /** The tip of the minaret. */
  tower: { x: number; y: number };
  /** Pixels of the canvas to one CSS pixel. */
  ratio: number;
}

interface Light {
  /** 0 by day and 1 at night, as the stars fade in. */
  night: number;
  bird: Rgb;
  trail: Rgb;
}

type Kind = "star" | "birds" | "starlings" | "plane";

/** Something passing through the sky. Draws itself and says whether it is still there. */
interface Passer {
  step(c: CanvasRenderingContext2D, dt: number, air: Air, light: Light): boolean;
}

/** Seconds from arriving to the first, and from the end of one to the start of the next. */
const FIRST = 1.2, NEXT_STAR = [8, 36] as const, NEXT_BY_DAY = [20, 75] as const;
/** After this long away, coming back to the page is a new visit. */
const AWAY = 60_000;

const within = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const smooth = (lo: number, hi: number, v: number): number => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const tint = (c: Rgb, alpha: number): string => `rgba(${c.map((v) => Math.round(v)).join(",")},${alpha.toFixed(3)})`;

/** The free sky between the words and the roofs around one place. */
function open(air: Air, x: number, reach: number): [top: number, bottom: number] {
  let top = 20;
  x = clamp(x, 0, air.w);
  for (const k of air.words) if (x + reach > k.l && x - reach < k.r) top = Math.max(top, k.b + 10);
  const bottom = Math.max(air.floor - 8, 40);
  return [Math.min(top, bottom - 24), bottom];
}

/** The highest a bird may be at one place. It slopes up beside the words, so that nothing has to jump on its way under them. */
const lid = (air: Air, x: number): number =>
  air.words.reduce((top, k) => Math.max(top, k.b + 14 - Math.max(0, k.l - x, x - k.r) * 0.6), 20);

/** Whether a straight line stays at least this far from all the words. */
function misses(air: Air, x0: number, y0: number, x1: number, y1: number, away: number): boolean {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8);
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps, y = y0 + ((y1 - y0) * i) / steps;
    if (air.words.some((k) => x > k.l - away && x < k.r + away && y > k.t - away && y < k.b + away)) return false;
  }
  return true;
}

/* ---------- a shooting star ---------- */

const PIECES = 30;
const WHITE = [255, 255, 255];

/**
 * A thread of light. It comes up out of nothing, is brightest a little past the middle and dies away again. Every
 * piece of the way goes on glowing after the star has passed, so the trail fades from its beginning, as real ones do.
 */
class Star implements Passer {
  /** Seconds since it lit up. */
  private t: number;
  private life: number;
  /** Seconds in which the glow falls to a third. */
  private glow = within(0.42, 0.62);
  private power = within(0.72, 1);
  private wide: number;
  /** Where on its way some of them flash once. */
  private flash = Math.random() < 0.4 ? within(0.6, 0.76) : -1;
  private x: number;
  private y: number;
  private dx: number;
  private dy: number;

  private constructor(air: Air, x: number, y: number, dx: number, dy: number, wait: number) {
    [this.x, this.y, this.dx, this.dy] = [x, y, dx, dy];
    this.t = -wait;
    this.wide = air.w < 700 ? within(1.5, 2) : within(1.9, 2.6);
    this.life = within(1.7, 2.5);
  }

  /** Finds it a way through the free sky, as long as there is room for. `lean` sends it the same way as another. */
  static find(air: Air, wait = 0, lean?: number): Star | null {
    const far = air.w * (air.w < 700 ? 0.9 : 0.58), edge = air.w * 0.07;
    // It lights up high in the sky. On a phone the times fill most of that, so half of them light up in the sky under the times.
    const high = air.floor * 0.75, under = Math.max(...air.words.map((k) => k.b)) + 12, both = under > high;
    for (let i = 0; i < 420; i++) {
      const long = Math.min(far, 900) * within(0.72, 1) * 0.8 ** Math.floor(i / 70), slope = within(0.14, 0.56);
      const angle = lean ?? (Math.random() < 0.5 ? slope : Math.PI - slope);
      const dx = Math.cos(angle) * long, dy = Math.sin(angle) * long, x = within(-edge, air.w + edge), y = both && Math.random() < 0.5 ? within(under, air.floor - 14) : within(4, high);
      if (x + dx < -edge || x + dx > air.w + edge || y + dy > air.floor - 10) continue;
      if (misses(air, x, y, x + dx, y + dy, 12)) return new Star(air, x, y, dx, dy, wait);
    }
    return null;
  }

  get lean(): number {
    return Math.atan2(this.dy, this.dx) + within(-0.05, 0.05);
  }

  /** How bright it is at a place on its way, from 0 to 1. */
  private shine(u: number): number {
    const flash = this.flash < 0 ? 0 : 0.5 * Math.exp(-(((u - this.flash) / 0.05) ** 2));
    return Math.min(1, 0.82 * Math.max(0, Math.sin(Math.PI * clamp(u, 0, 1) ** 1.25)) ** 1.15 + flash);
  }

  step(c: CanvasRenderingContext2D, dt: number, _air: Air, light: Light): boolean {
    this.t += dt;
    const { t, life, glow, x, y, dx, dy } = this;
    if (t <= 0) return true;
    if (t > life + glow * 5) return false;
    // It slows down a little on its way.
    const run = (p: number): number => p * (1.16 - 0.16 * p), p = Math.min(1, t / life), head = run(p);
    const turn = Math.atan2(dy, dx), nx = -Math.sin(turn), ny = Math.cos(turn), power = this.power * light.night;
    const g = c.createLinearGradient(x, y, x + dx * head, y + dy * head);
    const way: [u: number, wide: number][] = [];
    for (let k = 0; k <= PIECES; k++) {
      const q = (k / PIECES) * p, u = run(q), age = t - q * life, shine = this.shine(u);
      // Faintly green as it lights up, and faintly warm as it goes out.
      const colour = u < 0.45 ? mix([176, 232, 226], WHITE, u / 0.45) : mix(WHITE, [255, 224, 190], (u - 0.45) / 0.55);
      g.addColorStop(clamp(u / head, 0, 1), tint(colour, shine * Math.exp(-age / glow)));
      way.push([u, (0.3 + 0.7 * shine) * (1 + 0.5 * Math.min(1, age))]);
    }
    c.globalCompositeOperation = "lighter";
    c.fillStyle = g;
    for (const [wide, alpha] of [[0.5, 1], [1.1, 0.2], [2, 0.09], [3.4, 0.04]] as const) {
      c.globalAlpha = alpha * power;
      c.beginPath();
      way.forEach(([u, w], k) => c[k ? "lineTo" : "moveTo"](x + dx * u + nx * w * wide * this.wide, y + dy * u + ny * w * wide * this.wide));
      for (let k = way.length - 1; k >= 0; k--) {
        const [u, w] = way[k]!;
        c.lineTo(x + dx * u - nx * w * wide * this.wide, y + dy * u - ny * w * wide * this.wide);
      }
      c.fill();
    }
    c.globalAlpha = 1;
    if (t < life) {
      // The star itself is only a point, a little brighter than its trail.
      const hx = x + dx * head, hy = y + dy * head, shine = this.shine(head), round = this.wide * (1.2 + 1.6 * shine), point = c.createRadialGradient(hx, hy, 0, hx, hy, round);
      point.addColorStop(0, tint(WHITE, shine * power));
      point.addColorStop(0.3, tint(WHITE, shine * power * 0.7));
      point.addColorStop(0.55, tint([206, 224, 255], shine * power * 0.16));
      point.addColorStop(1, "rgba(190,214,255,0)");
      c.fillStyle = point;
      c.beginPath();
      c.arc(hx, hy, round, 0, 7);
      c.fill();
    }
    c.globalCompositeOperation = "source-over";
    return true;
  }
}

/* ---------- a flock of birds ---------- */

/** A smooth way through some places, measured along its length. */
class Way {
  readonly long: number;
  private at: [x: number, y: number, s: number][] = [];

  constructor(places: [number, number][]) {
    const get = (i: number): [number, number] => places[clamp(i, 0, places.length - 1)]!;
    let s = 0, last: [number, number] | null = null;
    for (let i = 0; i < places.length - 1; i++) {
      const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
      for (let k = 0; k < 18; k++) {
        const t = k / 18, q = [0, 1].map((n) => 0.5 * (2 * b[n]! + (c[n]! - a[n]!) * t + (2 * a[n]! - 5 * b[n]! + 4 * c[n]! - d[n]!) * t * t + (3 * b[n]! - a[n]! - 3 * c[n]! + d[n]!) * t ** 3)) as [number, number];
        if (last) s += Math.hypot(q[0] - last[0], q[1] - last[1]);
        this.at.push([...q, s]);
        last = q;
      }
    }
    this.long = s;
  }

  /** Where the way is after this many pixels. It goes on straight before its start and after its end. */
  place(s: number): [number, number] {
    const { at } = this;
    let lo = 0, hi = at.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (at[mid]![2] <= s) lo = mid;
      else hi = mid;
    }
    const a = at[lo]!, b = at[hi]!, t = (s - a[2]) / (b[2] - a[2] || 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
}

interface Bird { lag: number; side: number; size: number; beat: number; phase: number; rest: number; now: number; face: number }

class Flock implements Passer {
  private way: Way;
  private birds: Bird[] = [];
  private s = 0;
  private t = within(0, 50);
  private pace: number;
  private last = 0;

  constructor(air: Air) {
    const small = air.w < 700, ahead = Math.random() < 0.5 ? 1 : -1, x = (f: number): number => (ahead > 0 ? f : 1 - f) * air.w;
    const [, low] = open(air, air.w / 2, air.w), tight = low - open(air, air.w / 2, air.w * 0.2)[0];
    const spread = clamp(tight / 5, 9, 30);
    const mid = (px: number, f: number): [number, number] => {
      const [top, bottom] = open(air, px, 70);
      return [px, top + spread + Math.max(0, bottom - top - spread * 2) * clamp(f, 0, 1)];
    };
    const places: [number, number][] = [mid(x(-0.12), within(0.2, 0.9)), mid(x(0.08), within(0.2, 0.9))];
    if (Math.random() < 0.6) {
      // Round the minaret once or twice, and on.
      const rx = clamp(air.w * 0.075, 46, 116), ry = rx * 0.34, [top] = open(air, air.tower.x, rx);
      const cx = air.tower.x, cy = Math.max(air.tower.y - ry * 0.7, top + ry + spread * 0.8), turns = small || Math.random() < 0.6 ? 1 : 2;
      const near = (cx - x(0)) * ahead / air.w;
      if (near > 0.3) places.push(mid(x(near * 0.55), within(0.1, 0.6)));
      for (let k = 0; k <= turns * 8; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 4;
        places.push([cx + Math.cos(a) * rx * ahead, cy + Math.sin(a) * ry]);
      }
      places.push(mid(x(near + (1 - near) * 0.6), within(0, 0.5)));
    } else {
      for (const f of [0.34, 0.6, 0.84]) places.push(mid(x(f), within(0.05, 0.95)));
    }
    places.push(mid(x(1.02), within(0, 0.7)), mid(x(1.16), within(0, 0.7)));
    this.way = new Way(places);
    this.pace = small ? 46 : clamp(air.w / 17, 60, 92);
    // The way begins far outside the page. The first bird is just about to come in.
    this.s = air.w * 0.12 - 20;
    const count = Math.round(small ? within(6, 9) : within(9, 15)), size = small ? 6.2 : clamp(air.w / 165, 7, 9.5);
    for (let i = 0; i < count; i++) {
      const lag = i === 0 ? 0 : within(0.1, 1) * (small ? 74 : 150);
      this.birds.push({ lag, side: i === 0 ? 0 : within(-1, 1) * spread * (0.4 + (0.6 * lag) / 150), size: size * within(0.78, 1.14), beat: within(19, 25), phase: within(0, 6), rest: within(0, 6), now: within(0, 6), face: ahead });
      this.last = Math.max(this.last, lag);
    }
  }

  step(c: CanvasRenderingContext2D, dt: number, air: Air, light: Light): boolean {
    this.t += dt;
    this.s += dt * this.pace * (1 + 0.14 * Math.sin(this.t * 0.6));
    c.fillStyle = tint(light.bird, 0.9);
    for (const b of this.birds) {
      const s = this.s - b.lag, [x0, y0] = this.way.place(s), [x1, y1] = this.way.place(s + 6);
      const x = x0 + 7 * Math.sin(this.t * 0.55 + b.rest), y = Math.max(y0 + b.side, lid(air, x) + b.size * 0.6) + 4 * Math.sin(this.t * 0.8 + b.phase);
      // A few beats, then a short glide.
      const work = smooth(-0.55, -0.1, Math.sin(this.t * 0.9 + b.rest));
      // Seen from the side it narrows as it turns round, and widens again.
      b.face = clamp(x1 < x0 ? -1 : 1, b.face - dt * 7, b.face + dt * 7);
      b.now += dt * b.beat * (0.35 + 0.65 * work);
      if (x < -20 || x > air.w + 20) continue;
      const flap = Math.sin(b.now) * work + 0.28 * (1 - work);
      this.bird(c, x, y, b.size, flap, b.face, (y1 - y0) / (Math.hypot(x1 - x0, y1 - y0) || 1));
    }
    return this.s - this.last < this.way.long;
  }

  /** One bird. `face` is 1 while it flies to the right and -1 to the left, and `climb` is the slope of its way. */
  private bird(c: CanvasRenderingContext2D, x: number, y: number, size: number, flap: number, face: number, climb: number): void {
    const tilt = clamp(climb, -0.8, 0.8) * 0.5, cos = Math.cos(tilt) * size, sin = Math.sin(tilt) * size, side = Math.sign(face) || 1;
    const raise = 0.16 + 0.62 * flap, bend = 0.2 + 0.36 * flap, up = raise > 0;
    c.save();
    c.transform(cos * face, sin * Math.abs(face), -sin * side, cos, x, y);
    // As if seen a little from the side: the nearer wing is longer and swept back.
    c.beginPath();
    c.moveTo(up ? -0.08 : 0.2, up ? 0.1 : -0.02);
    c.quadraticCurveTo(0.42, -bend - 0.1, 0.78, -raise);
    c.quadraticCurveTo(0.34, -bend + 0.2, up ? 0.2 : -0.08, up ? -0.02 : 0.1);
    c.fill();
    c.beginPath();
    c.moveTo(0.16, -0.02);
    c.quadraticCurveTo(-0.3, -bend - 0.14, -0.98, -raise * 1.05);
    c.quadraticCurveTo(-0.42, -bend + 0.24, -0.16, 0.12);
    c.fill();
    c.beginPath();
    c.moveTo(0.44, 0.02);
    c.quadraticCurveTo(0.16, -0.14, -0.42, 0.06);
    c.quadraticCurveTo(0.12, 0.24, 0.44, 0.02);
    c.fill();
    c.restore();
  }
}

/* ---------- starlings before they settle for the night ---------- */

const COLS = 160, ROWS = 80;

/** A winter sunset in Britain: a few hundred starlings turning as one, then dropping behind the roofs. */
class Starlings implements Passer {
  private n: number;
  /** The birds by the square they are in, so that each only looks at those around it. */
  private first = new Int32Array(COLS * ROWS);
  private after: Int32Array;
  private x: Float32Array;
  private y: Float32Array;
  private z: Float32Array;
  private u: Float32Array;
  private v: Float32Array;
  private q: Float32Array;
  /** Which way each has been turning lately, which is the way it leans. */
  private bx: Float32Array;
  private by: Float32Array;
  private bz: Float32Array;
  private t = 0;
  private from: number;
  private stay = within(38, 52);
  private roost: number;
  private pace: number;
  private near: number;
  private phase = within(0, 6);
  private pictures: Pictures | null = null;

  constructor(air: Air) {
    const small = air.w < 700, n = (this.n = 180), list = (): Float32Array => new Float32Array(n);
    [this.x, this.y, this.z, this.u, this.v, this.q, this.bx, this.by, this.bz] = [list(), list(), list(), list(), list(), list(), list(), list(), list()];
    this.after = new Int32Array(n);
    this.from = Math.random() < 0.5 ? -1 : 1;
    this.roost = air.w * (this.from < 0 ? within(0.7, 0.86) : within(0.14, 0.3));
    this.pace = small ? 58 : 108;
    this.near = small ? 14 : 24;
    const y = this.aim(air, 0)[1], x = this.from < 0 ? -20 : air.w + 20;
    for (let i = 0; i < n; i++) {
      const a = within(0, 6.283), r = Math.sqrt(Math.random()) * (small ? 40 : 90);
      this.x[i] = x + this.from * Math.abs(Math.cos(a) * r) * 2.2;
      this.y[i] = y + Math.sin(a) * r * 0.4;
      this.z[i] = within(-1, 1) * (small ? 30 : 60);
      this.u[i] = -this.from * this.pace;
    }
  }

  /** What the flock turns around, wandering through the lower sky, where dark birds show best. */
  private aim(air: Air, t: number): [number, number] {
    const small = air.w < 700, reach = air.w * (small ? 0.24 : 0.22), quick = small ? 1.2 : 1;
    const x = air.w * 0.52 + reach * Math.sin(t * 0.19 * quick - (this.from * Math.PI) / 2 * 0.8) + reach * 0.3 * Math.sin(t * 0.43 + this.phase);
    const [top, bottom] = this.room(air, x, small ? 50 : 110);
    return [x, top + (bottom - top) * (0.5 + 0.22 * Math.sin(t * 0.31 + this.phase))];
  }

  /** The sky it has there. Over the roofs it would look like something on them, so it stays above the minaret if it can. */
  private room(air: Air, x: number, reach: number): [number, number] {
    const [free, bottom] = open(air, x, reach), top = Math.max(free, air.h * 0.4);
    return [top, Math.min(bottom, Math.max(air.tower.y, top + 100))];
  }

  step(c: CanvasRenderingContext2D, dt: number, air: Air, light: Light): boolean {
    this.t += dt;
    const { n, x, y, z, u, v, q, bx, by, bz, near, pace, t } = this, small = air.w < 700;
    const home = t > this.stay, [ax, ay] = home ? [this.roost, air.h + 30] : this.aim(air, t), high = this.room(air, ax, small ? 50 : 110);
    // The mass pulls itself long and thin, and round again. It fills the height there is.
    const tall = clamp((high[1] - high[0]) * 0.42, 22, 74) * (1 + 0.3 * Math.sin(t * 0.47 + this.phase)), long = Math.min(tall * (2.5 + 0.9 * Math.sin(t * 0.36)), air.w * 0.24);
    const slant = 0.42 * Math.sin(t * 0.55 + this.phase * 2);
    const hold = small ? 0.9 : 0.6, reach = near * near, apart = (near * 0.5) ** 2;
    const { first, after } = this, col = (v: number): number => clamp(Math.floor(v / near) + 8, 0, COLS - 1), row = (v: number): number => clamp(Math.floor(v / near) + 8, 0, ROWS - 1);
    first.fill(-1);
    for (let i = 0; i < n; i++) {
      const cell = row(y[i]!) * COLS + col(x[i]!);
      after[i] = first[cell]!;
      first[cell] = i;
    }
    let left = 0;
    for (let i = 0; i < n; i++) {
      let mx = 0, my = 0, mz = 0, mu = 0, mv = 0, mq = 0, k = 0, px = 0, py = 0, pz = 0;
      const xi = x[i]!, yi = y[i]!, zi = z[i]!;
      const x0 = col(xi - near), x1 = col(xi + near), y0 = row(yi - near), y1 = row(yi + near);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (let j = first[cy * COLS + cx]!; j >= 0; j = after[j]!) {
        const dx = x[j]! - xi, dy = y[j]! - yi, dz = z[j]! - zi, d = dx * dx + dy * dy + dz * dz;
        if (d > reach || j === i) continue;
        k++;
        mx += dx; my += dy; mz += dz;
        mu += u[j]!; mv += v[j]!; mq += q[j]!;
        if (d < apart) {
          const f = 1 - d / apart;
          px -= dx * f; py -= dy * f; pz -= dz * f;
        }
      }
      const ui = u[i]!, vi = v[i]!, qi = q[i]!;
      let fx = 0, fy = 0, fz = 0;
      if (k) {
        fx = (mu / k - ui) * 2.2 + (mx / k) * hold + px * 14;
        fy = (mv / k - vi) * 2.2 + (my / k) * hold + py * 14;
        fz = (mq / k - qi) * 2.2 + (mz / k) * hold + pz * 14;
      }
      // Free inside the shape, and turned back at its edge, which is what sends waves through it.
      const dx = xi - ax, dy = yi - ay - slant * clamp(dx, -long, long) * 0.5, ex = dx / long, ey = dy / tall, ez = zi / tall, out = Math.hypot(ex, ey, ez) || 1;
      const pull = home ? 230 : (small ? 170 : 230) * clamp(out - 0.7, 0, 1.8);
      fx -= (ex / out) * pull; fy -= (ey / out) * pull; fz -= (ez / out) * pull;
      // A slow wind that differs from place to place, so the shape never stands still.
      fx += 40 * Math.sin(yi * 0.034 + t * 0.9 + zi * 0.02);
      fy += 30 * Math.sin(xi * 0.02 - t * 0.7 + zi * 0.03);
      fz += 44 * Math.cos(xi * 0.016 + t * 0.6);
      const top = Math.max(lid(air, xi), air.h * 0.36), bottom = high[1];
      fy += 700 * clamp((top + 22 - yi) / 22, 0, 1.6);
      if (!home && t > 3) fx += 500 * clamp((30 - xi) / 30, 0, 1.6) - 500 * clamp((xi - air.w + 30) / 30, 0, 1.6);
      if (!home) fy -= 700 * clamp((yi - bottom + 18) / 22, 0, 1.6);
      let nu = ui + fx * dt, nv = vi + fy * dt, nq = qi + fz * dt;
      const speed = Math.hypot(nu, nv, nq) || 1, want = pace * (home ? 1.15 : 1) * (0.92 + (0.16 * ((i * 7) % 10)) / 10), ease = 1 + (want / speed - 1) * Math.min(1, dt * 5);
      nu *= ease; nv *= ease; nq *= ease;
      u[i] = nu; v[i] = nv; q[i] = nq;
      x[i] = xi + nu * dt; y[i] = yi + nv * dt; z[i] = zi + nq * dt;
      const lately = Math.min(1, dt * 4);
      bx[i]! += (fx - bx[i]!) * lately; by[i]! += (fy - by[i]!) * lately; bz[i]! += (fz - bz[i]!) * lately;
      if (y[i]! < air.h) left++;
    }
    this.draw(c, air, light);
    return left > 0 && t < this.stay + 25;
  }

  private draw(c: CanvasRenderingContext2D, { w, ratio }: Air, light: Light): void {
    const { n, x, y, z, u, v, q, bx, by, bz, t } = this, deep = w < 700 ? 24 : 48, size = w < 700 ? 2.5 : clamp(w / 380, 2.9, 4.2);
    const pictures = (this.pictures ??= new Pictures(light.bird, size * 1.3 * ratio));
    let middle = 0;
    for (let i = 0; i < n; i++) middle += z[i]! / n;
    // The farther ones first, paler and smaller.
    for (let layer = 0; layer < 3; layer++) {
      c.globalAlpha = [0.6, 0.78, 0.95][layer]!;
      for (let i = 0; i < n; i++) {
        const near = clamp((z[i]! - middle) / deep, -1, 1);
        if (Math.min(2, Math.floor((near + 1) * 1.5)) !== layer) continue;
        // It leans into its turns, so a flock that turns together goes dark and pale in waves.
        const ux = bx[i]!, uy = by[i]! - this.pace * 1.8, uz = bz[i]!;
        // A few beats, then a short glide.
        const beat = 0.1 + 0.85 * smooth(-0.6, -0.2, Math.sin(t * 1.7 + i * 2.4)) * Math.sin(t * 31 + i * 1.7);
        // Someone on the ground looks up at them.
        const { up, out } = LOOK;
        pictures.put(c, x[i]! * ratio, y[i]! * ratio, (1 + 0.3 * near) / 1.3, u[i]!, v[i]! * out - q[i]! * up, q[i]! * out + v[i]! * up, ux, uy * out - uz * up, uz * out + uy * up, beat);
      }
    }
    c.globalAlpha = 1;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
}

/** How far up someone looks to see the starlings. */
const LOOK = { up: Math.sin(0.45), out: Math.cos(0.45) };
const PITCHES = 7, ROLLS = 16, BEATS = 5, ACROSS = 35;

/**
 * One starling from every side and at every beat, drawn once. Hundreds of small shapes are slow to fill again for
 * every frame on a phone, and putting down ready pictures is quick.
 */
class Pictures {
  private sheet = document.createElement("canvas");
  private cell: number;

  /** `size` is from the body to the tip of a wing, in pixels of the canvas. */
  constructor(colour: Rgb, size: number) {
    const cell = (this.cell = Math.ceil(size * 2 + 4)), c = this.sheet.getContext("2d")!;
    this.sheet.width = cell * ACROSS;
    this.sheet.height = (cell * PITCHES * ROLLS * BEATS) / ACROSS;
    c.fillStyle = tint(colour, 1);
    for (let k = 0; k < PITCHES * ROLLS * BEATS; k++) {
      const pitch = ((Math.floor(k / (ROLLS * BEATS)) + 0.5) / PITCHES - 0.5) * Math.PI, roll = ((Math.floor(k / BEATS) % ROLLS) / ROLLS) * 2 * Math.PI, beat = ((k % BEATS) / (BEATS - 1)) * 1.9 - 0.85;
      // It flies to the right, more or less towards the viewer. The wings go to its sides, and up and down.
      const ahead = [Math.cos(pitch), 0], over = [-Math.sin(pitch) * Math.cos(roll), Math.sin(roll)], side = [Math.sin(pitch) * Math.sin(roll), Math.cos(roll)];
      const x0 = ((k % ACROSS) + 0.5) * cell, y0 = (Math.floor(k / ACROSS) + 0.5) * cell;
      const shape = (...at: [f: number, s: number, o: number][]): void => {
        c.beginPath();
        for (const [f, s, o] of at) c.lineTo(x0 + size * (ahead[0]! * f + side[0]! * s + over[0]! * o), y0 + size * (side[1]! * s + over[1]! * o));
        c.fill();
      };
      const rise = Math.sin(beat), reach = Math.cos(beat);
      for (const d of [1, -1]) shape([0.3, 0.06 * d, 0], [0.24, 0.46 * d * reach, 0.5 * rise], [-0.34, d * reach, rise], [-0.2, 0.06 * d, 0]);
      // The body is as thick from every side.
      c.beginPath();
      c.ellipse(x0, y0, Math.max(0.62 * ahead[0]!, 0.15) * size, 0.15 * size, 0, 0, 7);
      c.fill();
    }
  }

  /** Puts down the bird that flies along `f` with its back to `u`. Both are as someone looking at it sees them, with z towards them. */
  put(c: CanvasRenderingContext2D, x: number, y: number, scale: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number, beat: number): void {
    const flat = Math.hypot(fx, fy) || 1, cos = fx / flat, sin = fy / flat, pitch = Math.atan2(fz, flat), lift = Math.sin(pitch);
    const roll = Math.atan2(uy * cos - ux * sin, uz * Math.cos(pitch) - (ux * cos + uy * sin) * lift);
    const a = Math.min(PITCHES - 1, Math.floor((pitch / Math.PI + 0.5) * PITCHES)), b = Math.round((roll / (2 * Math.PI) + 1) * ROLLS) % ROLLS, d = clamp(Math.round(((beat + 0.85) / 1.9) * (BEATS - 1)), 0, BEATS - 1);
    const k = (a * ROLLS + b) * BEATS + d, { cell } = this;
    c.setTransform(cos * scale, sin * scale, -sin * scale, cos * scale, x, y);
    c.drawImage(this.sheet, (k % ACROSS) * cell, Math.floor(k / ACROSS) * cell, cell, cell, -cell / 2, -cell / 2, cell, cell);
  }
}

/* ---------- a plane, high up ---------- */

class Plane implements Passer {
  private t = 0;
  private x0: number;
  private y0: number;
  private dx: number;
  private dy: number;
  private long: number;
  private pace: number;
  /** Seconds until a piece of the trail is gone. */
  private lasts: number;
  private lumps: number[];

  constructor(air: Air) {
    const small = air.w < 700, ahead = Math.random() < 0.5 ? 1 : -1, from = ahead > 0 ? -12 : air.w + 12, to = air.w - from;
    const free = open(air, air.w / 2, air.w), room = free[1] - free[0];
    // The steepest of a few clear ways across.
    let best: [number, number, number] | null = null;
    for (let i = 0; i < 240; i++) {
      const a = within(0.12, 0.92) * free[1], b = within(0.06, 0.8) * free[1], steep = Math.abs(b - a) - Math.max(0, b - a) * 0.6;
      if (Math.abs(b - a) > air.w * 0.42 || !misses(air, from, a, to, b, 16)) continue;
      const score = steep - (a + b) * 0.35 + within(0, 60);
      if (!best || score > best[2]) best = [a, b, score];
    }
    const [a, b] = best ?? [free[0] + room * 0.5, free[0] + room * 0.3];
    [this.x0, this.y0, this.dx, this.dy] = [from, a, to - from, b - a];
    this.long = Math.hypot(this.dx, this.dy);
    this.pace = small ? 17 : clamp(air.w / 46, 20, 34);
    this.lasts = small ? 20 : 30;
    const roll = dice(1 + Math.floor(Math.random() * 1e6));
    this.lumps = Array.from({ length: 64 }, () => roll());
  }

  step(c: CanvasRenderingContext2D, dt: number, air: Air, light: Light): boolean {
    this.t += dt;
    const { long, pace, lasts } = this, ux = this.dx / long, uy = this.dy / long, s = this.t * pace, end = Math.max(0, s - lasts * pace);
    if (end > long + 20) return false;
    const at = (d: number): [number, number] => [this.x0 + ux * d, this.y0 + uy * d];
    // A piece's own lumps stay with it as the plane flies on.
    const lump = (d: number): number => {
      const f = d / 26, i = Math.floor(f), e = f - i, get = (k: number): number => this.lumps[((k % 64) + 64) % 64]!;
      return get(i) + (get(i + 1) - get(i)) * e * e * (3 - 2 * e);
    };
    const gap = 9, first = Math.min(s - gap, long + 40);
    if (first > end) {
      const [hx, hy] = at(first), [tx, ty] = at(end), size = air.w < 700 ? 0.75 : 1;
      const age = (d: number): number => (s - d) / (lasts * pace);
      for (const [wide, alpha] of [[1.9, 0.16], [1.25, 0.24], [0.62, 0.5]] as const) {
        const g = c.createLinearGradient(hx, hy, tx, ty);
        for (let k = 0; k <= 12; k++) {
          const a = age(first - ((first - end) * k) / 12);
          g.addColorStop(k / 12, tint(light.trail, alpha * smooth(0, 0.02, a + 0.012) * clamp(1 - a, 0, 1) ** 1.3));
        }
        c.fillStyle = g;
        const over: [number, number][] = [], under: [number, number][] = [];
        for (let d = first; ; d = Math.max(end, d - 7)) {
          const a = age(d), [px, py] = at(d), sink = a * a * 7 * size;
          const half = size * wide * (0.7 + 8.2 * a ** 0.8 * (0.62 + 0.76 * lump(d)));
          const lift = size * a * 7 * (lump(d + 700) - 0.5);
          over.push([px + uy * (half + lift), py - ux * (half + lift) + sink]);
          under.push([px - uy * (half - lift), py + ux * (half - lift) + sink]);
          if (d <= end) break;
        }
        c.beginPath();
        over.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
        for (const [px, py] of under.reverse()) c.lineTo(px, py);
        c.fill();
      }
    }
    if (s < long + 20) {
      const [px, py] = at(s), k = air.w < 700 ? 3.4 : 4.6;
      c.save();
      c.transform(ux * k, uy * k, -uy * k, ux * k, px, py);
      c.fillStyle = tint(mix(light.trail, [255, 255, 255], 0.6), 0.96);
      c.beginPath();
      c.moveTo(1.15, 0);
      c.lineTo(0.55, -0.17); c.lineTo(0.3, -0.17); c.lineTo(-0.35, -1.05); c.lineTo(-0.55, -1.05); c.lineTo(-0.2, -0.16);
      c.lineTo(-0.85, -0.12); c.lineTo(-1.12, -0.46); c.lineTo(-1.26, -0.46); c.lineTo(-1.12, 0);
      c.lineTo(-1.26, 0.46); c.lineTo(-1.12, 0.46); c.lineTo(-0.85, 0.12);
      c.lineTo(-0.2, 0.16); c.lineTo(-0.55, 1.05); c.lineTo(-0.35, 1.05); c.lineTo(0.3, 0.17); c.lineTo(0.55, 0.17);
      c.fill();
      c.restore();
    }
    return true;
  }
}

/* ---------- the sky itself ---------- */

export class Alive {
  private canvas: HTMLCanvasElement;
  private twinkles: HTMLElement;
  private c: CanvasRenderingContext2D;
  private air: Air | null = null;
  private light: Light | null = null;
  /** What can pass at this time of day. */
  private kinds: Kind[] = [];
  private passing: Passer[] = [];
  /** Seconds until the next one. */
  private due = FIRST;
  private last: Kind | null = null;
  private moving = false;
  private going = false;
  private before = 0;

  constructor(canvas: HTMLCanvasElement, twinkles: HTMLElement) {
    this.canvas = canvas;
    this.twinkles = twinkles;
    this.c = canvas.getContext("2d")!;
  }

  /** Never called for someone whose device asks for less motion: their sky stands still. */
  start(): void {
    this.moving = true;
    setInterval(() => this.tick(), 500);
    let left = 0;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) left = Date.now();
      else if (Date.now() - left > AWAY) this.again();
    });
  }

  /** Starts again, as if someone had just arrived. A plane from the afternoon must not fly on at night. */
  private again(): void {
    this.passing = [];
    this.due = FIRST;
  }

  /** Takes the sky as it was just drawn. `town` is how high the town stands. */
  see(w: number, h: number, town: number, p: Palette, month: number): void {
    const scale = Math.max(w / 2200, town / 160), night = Number(p.css["--night"]), ratio = Math.min(3, devicePixelRatio || 1), { height, evening } = p;
    // Day turns to night in one step only when someone goes to another day.
    if (this.light && Math.abs(night - this.light.night) > 0.3) this.again();
    // Zooming in a browser changes this, but not the size of the canvas.
    const zoomed = this.air?.ratio !== ratio;
    this.air = { w, h, words: [], floor: h - town * 0.42, tower: { x: w / 2 + 116 * scale, y: h - 154 * scale }, ratio };
    this.light = {
      night,
      bird: mix(p.near, [12, 18, 44], 0.45),
      // White by day, and lit from below while the sun is low.
      trail: mix(WHITE, evening ? [255, 160, 86] : [255, 200, 162], clamp((12 - height) / 12, 0, 1) * 0.55),
    };
    // Starlings gather around sunset from October to March.
    const gather = evening && height < 4 && height > -4 && (month < 3 || month > 8);
    // In the twilight before the stars come out only planes still show.
    this.kinds = night > 0.3 ? ["star"] : gather ? ["starlings", "plane"] : height > -4 ? ["birds", "plane"] : ["plane"];
    this.twinkles.hidden = !this.moving || night <= 0;
    this.read();

    const wide = Math.round(w * ratio), high = Math.round(h * ratio);
    if (this.canvas.width === wide && this.canvas.height === high && !zoomed) return;
    // Another day's words can make the sky a little higher or lower. What passes only has to go when a phone is turned, or so.
    if (zoomed || this.canvas.width !== wide || Math.abs(this.canvas.height / high - 1) > 0.25) this.again();
    this.canvas.width = wide;
    this.canvas.height = high;
    this.c.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.twinkle(this.air);
    this.read();
  }

  /** Finds the words over the sky, by their letters and not by their boxes, which are wider. */
  private read(): void {
    const { air } = this, hero = this.canvas.getBoundingClientRect(), range = document.createRange();
    if (!air) return;
    const box = (r: DOMRect): Box | null => (r.width && r.height ? { l: r.left - hero.left, r: r.right - hero.left, t: r.top - hero.top, b: r.bottom - hero.top } : null);
    air.words = [];
    for (const el of document.querySelectorAll(".bar .name, .bar nav a, h1 span, #when, #back, #share, .day p, #moon, .step button, #times")) {
      range.selectNodeContents(el);
      const found = box(el.matches(".name, #moon, button, #times") ? el.getBoundingClientRect() : range.getBoundingClientRect());
      // Only on phones do the times stand in the sky, and not under it.
      if (found && found.t < air.h) air.words.push(found);
    }
    for (const el of this.twinkles.children as HTMLCollectionOf<HTMLElement>) {
      const x = parseFloat(el.style.left), y = parseFloat(el.style.top);
      el.hidden = air.words.some((k) => x > k.l - 10 && x < k.r + 10 && y > k.t - 10 && y < k.b + 10);
    }
  }

  /** Sends something across now. */
  send(kind: Kind): void {
    // The headline may have changed since the sky was drawn.
    this.read();
    const { air } = this;
    if (!air) return;
    if (kind === "star") {
      const star = Star.find(air), second = star && Math.random() < 0.12 ? Star.find(air, within(0.5, 1.6), star.lean) : null;
      this.passing.push(...[star, second].filter((s) => s != null));
      // No way through this time. The next try is not a whole pause away.
      if (!star) this.due = 1;
    } else this.passing.push(kind === "birds" ? new Flock(air) : kind === "starlings" ? new Starlings(air) : new Plane(air));
    this.last = kind;
    this.run();
  }

  private tick(): void {
    const { kinds, passing, last } = this;
    if (!kinds.length || passing.length || document.hidden || scrollY > (this.air?.h ?? 0) * 0.8) return;
    if ((this.due -= 0.5) > 0) return;
    const [soonest, latest] = kinds[0] === "star" ? NEXT_STAR : NEXT_BY_DAY;
    this.due = within(soonest, latest);
    // Either one, but more often the one that didn't come last.
    const others = kinds.filter((k) => k !== last);
    this.send(others.length === 1 && Math.random() < 0.7 ? others[0]! : kinds[Math.floor(Math.random() * kinds.length)]!);
  }

  private run(): void {
    if (this.going) return;
    this.going = true;
    this.before = performance.now();
    const step = (now: number): void => {
      const dt = clamp((now - this.before) / 1000, 0, 0.05);
      this.before = now;
      this.draw(dt);
      if (this.passing.length) requestAnimationFrame(step);
      else this.going = false;
    };
    requestAnimationFrame(step);
  }

  private draw(dt: number): void {
    const { c, air, light } = this;
    if (!air || !light) return;
    c.clearRect(0, 0, air.w, air.h);
    this.passing = this.passing.filter((p) => p.step(c, dt, air, light));
  }

  /** A few of the stars glow and fade, each at its own pace. The same ones on every visit. */
  private twinkle({ w, h, floor }: Air): void {
    const roll = dice(23), many = clamp(Math.round((w * h) / 17000), 16, 60);
    this.twinkles.innerHTML = Array.from({ length: many }, () => {
      const x = roll() * w, y = 12 + roll() ** 1.2 * (floor - 24), size = (7 + roll() ** 2 * 9).toFixed(1), slow = 2.6 + roll() * 4.4, late = roll() * 7;
      return `<i${roll() > 0.78 ? ' class="warm"' : ""} style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${size}px;height:${size}px;animation-duration:${slow.toFixed(2)}s;animation-delay:-${late.toFixed(2)}s"></i>`;
    }).join("");
  }
}
