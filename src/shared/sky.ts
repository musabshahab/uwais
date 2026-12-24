/** The colours of the sky and the land, keyed by the sun's height in degrees. */

import type { Day } from "./day.ts";
import { sunOf } from "./sun.ts";
import type { Minutes } from "./times.ts";

export type Rgb = number[];
/** Five colours from the top of the sky to the horizon. */
export type Stops = Rgb[];

export const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgb = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v)).join(",")})`;
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i]! - v) * t);
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** WCAG relative luminance. */
export function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

type Ramp<T> = [number, T][];

function between<T>(ramp: Ramp<T>, x: number, blend: (a: T, b: T, t: number) => T): T {
  if (x <= ramp[0]![0]) return ramp[0]![1];
  for (let i = 1; i < ramp.length; i++) {
    const [x1, b] = ramp[i]!, [x0, a] = ramp[i - 1]!;
    if (x <= x1) return blend(a, b, (x - x0) / (x1 - x0));
  }
  return ramp[ramp.length - 1]![1];
}
export const colourAt = (ramp: Ramp<Rgb>, x: number): Rgb => between(ramp, x, mix);
const stopsAt = (ramp: Ramp<Stops>, x: number): Stops => between(ramp, x, (a, b, t) => a.map((c, i) => mix(c, b[i]!, t)));

const five = (s: string): Stops => s.split(" ").map(hex);
const NIGHT: Ramp<Stops> = [[-90, five("#040716 #080e2b #0f1a45 #17265c #20336f")], [-18, five("#050919 #0a1234 #13204f #1e3069 #2c437f")]];
const HIGH: Ramp<Stops> = [[18, five("#17579c #2873b4 #5c9fd2 #9fcae4 #dcecee")], [50, five("#0d529c #1f70b8 #4a99d8 #86c0e8 #c5e4f3")]];
const MORNING: Ramp<Stops> = [
  ...NIGHT,
  [-12, five("#091233 #132458 #27407f #4a6097 #7f86ae")],
  [-7, five("#0f2154 #20407e #4e659c #9a8cb0 #dba0a6")],
  [-3, five("#173a78 #2f5a94 #7387b2 #d3a7b4 #fbc09f")],
  [1, five("#1f4d8c #38699f #8aa6c4 #eec3b0 #ffdca8")],
  [7, five("#1d5698 #306faa #79a8cc #c9d3cf #ffecc6")],
  ...HIGH,
];
const EVENING: Ramp<Stops> = [
  ...NIGHT,
  [-12, five("#0a0f33 #171d55 #33307a #5c4386 #96587f")],
  [-7, five("#121848 #282a6c #5a3f86 #a5527f #e5766a")],
  [-3, five("#182860 #37397c #86508a #dd6c68 #ff9f58")],
  [1, five("#1f3c78 #46508a #a96c8b #f28a5e #ffc163")],
  [8, five("#28548c #46688f #a39c9c #efbd7e #ffdf94")],
  [12, five("#205694 #3a6f9f #8fa9b4 #e8cf9f #ffe9b0")],
  ...HIGH,
];

/**
 * 0 for the morning's colours and 1 for the evening's. They ease into each other in the hour after noon,
 * and again in the two hours around the middle of the night, which in summer is not dark enough to hide a jump.
 */
function eveningness(noon: Minutes, m: Minutes): number {
  const night = m < noon ? noon - 720 : noon + 720;
  return Math.min(m < noon ? 1 : clamp((m - noon) / 60, 0, 1), clamp((night + 60 - m) / 120, 0, 1));
}

/** The sky at a moment of a day. */
export function skyAt(day: Day, m: Minutes): Stops {
  const sun = sunOf(day), h = sun.height(m), pm = stopsAt(EVENING, h), t = eveningness(sun.noon, m);
  return stopsAt(MORNING, h).map((c, i) => mix(c, pm[i]!, t));
}

/** The land is light while the sun is up and dark while it is down. */
export function landAt(height: number, evening: boolean): Rgb {
  if (height > -0.85) {
    return colourAt(evening
      ? [[-0.8, hex("#ffd0a6")], [8, hex("#fbe6c6")], [14, hex("#f7eedd")], [20, hex("#f0f4f3")]]
      : [[-0.8, hex("#f9ddd0")], [7, hex("#fbeee0")], [18, hex("#f0f4f3")]], height);
  }
  return colourAt([[-18, hex("#070c22")], [-7, hex(evening ? "#1a1640" : "#121a45")], [-0.9, hex(evening ? "#3a2350" : "#28305f")]], height);
}

export function gradient(stops: Stops, at: number[] = [0, 0.4, 0.65, 0.85, 1]): string {
  return `linear-gradient(180deg,${stops.map((c, i) => `${rgb(c)} ${(at[i]! * 100).toFixed(1)}%`).join(",")})`;
}

/** Every colour the page takes from one moment of a day, as CSS values. */
export interface Palette {
  stops: Stops;
  height: number;
  /** Past the day's noon. */
  evening: boolean;
  /** The sun is above the horizon. */
  up: boolean;
  land: Rgb;
  /** The nearest roofs. */
  near: Rgb;
  css: Record<string, string>;
}

export function paletteAt(day: Day, m: Minutes, doorsOpen: boolean): Palette {
  const sun = sunOf(day), height = sun.height(m), evening = m >= sun.noon, up = height > -0.85;
  const stops = skyAt(day, m), land = landAt(height, evening);
  const ink = up ? hex("#101a3a") : hex("#f1f3ff");
  const near = up ? mix(hex("#22365e"), stops[1]!, 0.35) : mix(land, hex("#04060f"), 0.35);
  const mark = up
    ? mix(mix(land, stops[3]!, 0.55), mix(land, stops[2]!, 0.38), clamp((height - 8) / 5, 0, 1))
    : mix(land, hex("#ffffff"), 0.14);
  const jumuah = up ? mix(land, hex("#96693c"), 0.13) : mix(land, hex("#ffdcb0"), 0.09);
  return {
    stops, height, evening, up, land, near,
    css: {
      "--land": rgb(land),
      "--ink": rgb(ink),
      "--soft": rgb(mix(ink, land, up ? 0.22 : 0.18)),
      "--mark": rgb(mark),
      "--jumuah": rgb(jumuah),
      "--rule": up ? "#101a3a33" : "#ffffff33",
      "--near": rgb(near),
      "--mid": rgb(mix(near, stops[2]!, 0.42)),
      "--far": rgb(mix(near, stops[2]!, 0.8)),
      "--lamp": String(clamp((1 - height) / 4, 0, 1) * (doorsOpen ? 1 : 0.8)),
      "--night": String(clamp((-height - 5) / 9, 0, 1)),
      "--sun": rgb(colourAt([[-1, hex(evening ? "#ffe08a" : "#ffd27a")], [6, hex(evening ? "#fff3cc" : "#ffefbe")], [16, hex("#fffbee")]], height)),
    },
  };
}
