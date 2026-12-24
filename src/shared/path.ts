/** The sun's arc across the page: up on the left, down on the right, and by night back again below the land. */

import { clamp } from "./sky.ts";
import type { Day } from "./day.ts";
import type { Minutes } from "./times.ts";

/** Minutes between sunrise and Maghrib on about the shortest and the longest day of the year. */
const SHORTEST = 435, LONGEST = 1050;

/** How big a day's arc is: 0 in the middle of winter, when the sun is out for the shortest time, and 1 in the middle of summer. */
export const sizeOfArc = (day: Day): number => clamp((day.at[4]! - day.at[1]! - SHORTEST) / (LONGEST - SHORTEST), 0, 1);

/**
 * Where the sun is on the arc of its day. `across` is 0 where it rises and 1 where it sets, and passes evenly. `up` is 0 at both
 * ends and 1 at the top, halfway between them, which makes the arc half an ellipse. At night it is the other half, below 0.
 */
export function onArc(day: Day, m: Minutes): { across: number; up: number } {
  const rise = day.at[1]!, set = day.at[4]!, half = (t: number): number => 2 * Math.sqrt(t * (1 - t));
  if (m >= rise && m <= set) {
    const across = (m - rise) / (set - rise);
    return { across, up: half(across) };
  }
  const gone = ((m - set + 1440) % 1440) / (1440 - (set - rise));
  return { across: 1 - gone, up: -half(gone) };
}
