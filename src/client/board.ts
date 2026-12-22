/** The words and figures around the scene: the headline, the date and the table of times. */

import { COLUMNS, type Day, type Next } from "../shared/day.ts";
import { time12, type Minutes } from "../shared/times.ts";
import { untilHtml, type Headline } from "../shared/words.ts";
import { $, setHtml, setText } from "./dom.ts";
import { column } from "./scene.ts";

export function showHeadline(h: Headline): void {
  setText($("what"), h.what);
  setHtml($("until"), untilHtml(h));
  setText($("when"), h.detail);
}

const time = (t: Minutes | null | undefined): string => (t == null ? "" : time12(t));

export function showTimes(day: Day, next: Next | null): void {
  const on = markedColumn(next);
  for (const i of COLUMNS) {
    setText(column("hd", i).firstElementChild!, day.names[i]!);
    setText(column("be", i), time(day.begins[i]));
    setText(column("ja", i), time(day.jamaat[i]));
    for (const kind of ["hd", "be", "ja"] as const) column(kind, i).classList.toggle("on", i === on);
  }
}

/** The column to mark: the prayer that is next, while it is still today's. */
export const markedColumn = (next: Next | null): number | null => (next?.ahead === 0 ? next.i : null);
