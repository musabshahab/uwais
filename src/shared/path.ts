/** The sun's path across the page: when the sun is on it, and where. */

import { DAY_MS, type Minutes } from "./times.ts";
import type { Day, Timetable } from "./day.ts";

/** Minutes the sun stays on its path after Isha's jamaat. */
const AFTER_ISHA = 60;

/** The first and last minute of a day's path. The last can be after midnight, counted on from the same day. */
export function pathTimes(day: Day): [Minutes, Minutes] {
  const isha = day.at[5]!;
  return [day.at[0]! - 100, Math.max(isha, day.jamaat[5] ?? isha + 40) + AFTER_ISHA];
}

/** The minute of its path the sun is at, or null at night, between the end of one day's path and the start of the next. */
export function onPath(table: Timetable, ms: number, minutes: Minutes): Minutes | null {
  // A path that goes on past midnight is finished first.
  const before = table.day(ms - DAY_MS), late = minutes + 1440;
  if (before.known && late < pathTimes(before)[1]) return late;
  const [first, last] = pathTimes(table.day(ms));
  return minutes >= first && minutes <= last ? minutes : null;
}

/** Turns a time into a place across the page: a smooth, always forward curve through (time, column centre). */
export class Warp {
  readonly start: Minutes;
  readonly end: Minutes;
  private X: number[];
  private M: number[];
  private slope: number[] = [];

  /** `margin` is the room the sun needs at either side of the page, so that all of it shows from first to last. */
  constructor(day: Day, cx: number[], width: number, margin: number) {
    [this.start, this.end] = pathTimes(day);
    this.X = [Math.min(margin, cx[0]! - 4), ...cx, Math.max(width - margin, cx[5]! + 4)];
    this.M = [this.start, ...day.at, this.end];
    const pace = this.M.slice(1).map((m, i) => (this.X[i + 1]! - this.X[i]!) / (m - this.M[i]!));
    this.slope = this.M.map((_, i) => {
      const a = pace[i - 1], b = pace[i];
      return a == null ? b! : b == null ? a : (2 * a * b) / (a + b);
    });
  }

  x(m: Minutes): number {
    const { M, X, slope } = this;
    m = Math.min(this.end, Math.max(this.start, m));
    let i = 0;
    while (i < M.length - 2 && m > M[i + 1]!) i++;
    const h = M[i + 1]! - M[i]!, u = (m - M[i]!) / h, a = u * u, b = a * u;
    return (2 * b - 3 * a + 1) * X[i]! + (b - 2 * a + u) * h * slope[i]! + (3 * a - 2 * b) * X[i + 1]! + (b - a) * h * slope[i + 1]!;
  }

  /** The minute of the day whose sun stands at this distance from the left. */
  minutes(x: number): Minutes {
    let lo = this.start, hi = this.end;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      if (this.x(mid) < x) lo = mid;
      else hi = mid;
    }
    return Math.min(1439, Math.max(0, (lo + hi) / 2));
  }
}
