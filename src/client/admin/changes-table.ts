/** Exactly which times an import changes, old and new. */

import type { Plan, Problem } from "../../shared/check.ts";
import { FIELDS, LABEL, formatDay, isFriday, time24, toMs, type DayRow, type Field } from "../../shared/times.ts";
import { escape } from "../../shared/html.ts";
import { boxText } from "./grid.ts";
import { count } from "./say.ts";

/** How many days to show before "Show all". On a phone each day takes several lines. */
const first = (): number => (matchMedia("(min-width: 744px)").matches ? 15 : 5);

/** Which of the two tables show every day. */
export type Shown = { changed: boolean; added: boolean };

export function changesTables(plan: Plan, saved: ReadonlyMap<string, DayRow>, shown: Shown): string {
  const rows = new Map(plan.rows.map((r) => [r.date, r]));
  const changed = plan.changed.map((d) => rows.get(d)!), added = plan.added.flatMap((d) => rows.get(d) ?? []);
  const wrong = new Map(plan.problems.map((p) => [p.date + p.field, p]));
  const table = (kind: keyof Shown, title: string, days: DayRow[], all: boolean): string => tableOf(kind, title, days, saved, wrong, all);
  return table("changed", `${count(changed.length, "day")} with times that change`, changed, shown.changed)
    + table("added", `${count(added.length, "new day")}`, added, shown.added);
}

function tableOf(kind: keyof Shown, title: string, rows: DayRow[], saved: ReadonlyMap<string, DayRow>, wrong: ReadonlyMap<string, Problem>, all: boolean): string {
  if (!rows.length) return "";
  // Columns in which nothing changes would only bury the ones that matter.
  const fields = FIELDS.filter((f) => rows.some((r) => (kind === "added" ? r[f] != null : r[f] !== saved.get(r.date)?.[f])));
  const few = first(), cut = !all && rows.length > few + 3;
  const body = (cut ? rows.slice(0, few) : rows).map((r) => {
    const ms = toMs(r.date);
    return `<tr${isFriday(ms) ? ' class="friday"' : ""}><th scope="row">${formatDay(ms, { weekday: "short" })} <b>${formatDay(ms, { day: "numeric", month: "short", year: "numeric" })}</b></th>${fields.map((f) => cell(f, r, saved.get(r.date), wrong.get(r.date + f))).join("")}</tr>`;
  }).join("");
  return `<section class="changes ${kind}"><h3>${title}</h3><div class="wide" tabindex="0" role="group" aria-label="${title}"><table><thead><tr><th scope="col">Day</th>${fields.map((f) => `<th scope="col">${LABEL[f]}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>${
    cut ? `<button type="button" class="button" data-all="${kind}">Show all ${rows.length.toLocaleString("en-GB")} days</button>` : ""}</section>`;
}

function cell(f: Field, row: DayRow, old: DayRow | undefined, problem: Problem | undefined): string {
  const now = row[f], was = old?.[f] ?? null;
  if (now == null) return `<td data-label="${LABEL[f]}" class="empty"></td>`;
  const kind = [old && now !== was ? "new" : old ? "same" : "", problem?.level === "error" ? "stop" : problem ? "look" : ""].filter(Boolean).join(" ");
  const time = !old || now === was ? time24(now) : `${was == null ? "" : `<s><span class="vh">was </span>${boxText(was)}</s> `}<b><span class="vh">now </span>${time24(now)}</b>`;
  return `<td data-label="${LABEL[f]}"${kind && ` class="${kind}"`}${problem ? ` title="${escape(problem.text)}"` : ""}>${problem ? `<mark>${time}</mark>` : time}</td>`;
}
