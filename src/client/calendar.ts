/** What the page of a month and the one of Ramadan have in common. */

import { monthLook } from "../shared/month.ts";
import { $, setHtml, stillness } from "./dom.ts";
import type { Live } from "./live.ts";

/** Light while the sun is up, dark while it is down. */
export function light(live: Live): void {
  const { day, minutes } = live.clock(), look = monthLook(live.table.day(day), minutes), root = document.documentElement.dataset;
  if (root.look !== look) root.look = look;
}

/** The row of months, with the open one in the middle: the row is wider than a phone. */
export function showMonths(links: string): void {
  const months = $("months");
  setHtml(months, links);
  const on = months.querySelector<HTMLElement>("[aria-current]");
  if (on) months.scrollLeft = on.offsetLeft - (months.clientWidth - on.offsetWidth) / 2;
}

export const scrollToToday = (): void =>
  document.getElementById("today-row")?.scrollIntoView({ block: "center", behavior: stillness.matches ? "auto" : "smooth" });
