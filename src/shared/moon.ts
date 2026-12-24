/** The shape of the moon, for drawing. */

import { DAY_MS } from "./times.ts";

/** The part of the moon that is lit in the middle of a day, as the path of a shape around 0,0. */
export function litMoon(ms: number, radius: number): string {
  // Counted from the new moon of 6 January 2000.
  const age = ((ms / DAY_MS + 0.5 + 2440587.5 - 2451550.1) / 29.530588853) % 1;
  const waning = age > 0.5, q = waning ? 1 - age : age, inner = radius * Math.abs(Math.cos(2 * Math.PI * q));
  // Seen from Britain, it grows from the right and fades towards the left.
  const outside = waning ? 0 : 1, crescent = q < 0.25;
  return `M0 ${-radius}A${radius} ${radius} 0 0 ${outside} 0 ${radius}A${inner.toFixed(2)} ${radius} 0 0 ${crescent ? 1 - outside : outside} 0 ${-radius}Z`;
}
