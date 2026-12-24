/**
 * The sun's height through a day, used only to draw the sky.
 * No prayer time shown anywhere on the site comes from here.
 */

import type { Minutes } from "./times.ts";
import type { Day } from "./day.ts";

const RAD = Math.PI / 180;

/** The place that best fits the mosque's own 2027 sunrise and maghrib times. */
const LAT = 55;
const LON = -1.35;

/** The height of the sun's middle as its upper edge comes up or goes down. */
export const HORIZON = -0.833;

function solar(ms: number): { sin: number; cos: number; noonUtc: number } {
  const n = (ms - Date.UTC(2000, 0, 1)) / 864e5;
  const g = (357.529 + 0.98560028 * n) * RAD;
  const q = 280.459 + 0.98564736 * n;
  const lon = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = 23.439 * RAD;
  const dec = Math.asin(Math.sin(tilt) * Math.sin(lon));
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(lon), Math.cos(lon)) / RAD;
  let eq = (q - ra) % 360;
  if (eq > 180) eq -= 360;
  if (eq < -180) eq += 360;
  return {
    sin: Math.sin(LAT * RAD) * Math.sin(dec),
    cos: Math.cos(LAT * RAD) * Math.cos(dec),
    noonUtc: 720 - 4 * LON - 4 * eq,
  };
}

/** Minutes from noon until the sun is at this height, or null if it never is. */
function minutesFromNoon(s: { sin: number; cos: number }, height: number): number | null {
  const c = (Math.sin(height * RAD) - s.sin) / s.cos;
  return Math.abs(c) > 1 ? null : (Math.acos(c) / RAD) * 4;
}

export interface Sun {
  noon: Minutes;
  /** Minutes of daylight. */
  light: number;
  /** Height in degrees above the horizon. */
  height(m: Minutes): number;
}

const suns = new WeakMap<Day, Sun>();

/** The sun for a day, stretched slightly so that it rises and sets exactly at that day's times. */
export function sunOf(day: Day): Sun {
  let sun = suns.get(day);
  if (!sun) {
    const s = solar(day.ms), rise = day.at[1]!, set = day.at[4]!;
    const noon = (rise + set) / 2, half = (set - rise) / 2;
    const pace = (minutesFromNoon(s, HORIZON) ?? half) / half;
    sun = {
      noon,
      light: set - rise,
      height: (m) => Math.asin(s.sin + s.cos * Math.cos(((m - noon) * pace) / 4 * RAD)) / RAD,
    };
    suns.set(day, sun);
  }
  return sun;
}

/** Rough times for a day the timetable does not cover, so the sky can still be drawn. Never shown. */
export function sunTimes(ms: number, offset: number): Minutes[] {
  const s = solar(ms), noon = s.noonUtc + offset;
  const half = minutesFromNoon(s, HORIZON) ?? 360, dusk = Math.min(minutesFromNoon(s, -15) ?? 1e9, half + 95);
  const afternoon = half * 0.55;
  return [noon - dusk, noon - half, noon + 5, noon + afternoon, noon + half, noon + dusk].map(Math.round);
}
