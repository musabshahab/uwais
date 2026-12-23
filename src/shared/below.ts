/** What Today shows under the sky: Jumu’ah, the week's changes and the announcements. */

import { comingChanges, MOVES_ON } from "./coming.ts";
import type { Day, Timetable } from "./day.ts";
import { escape } from "./html.ts";
import { gradient, skyAt } from "./sky.ts";
import type { Notice, NoticeSky } from "./site.ts";
import { formatDay, time12, toDate } from "./times.ts";
import { comingJumuah } from "./words.ts";

/** Written by the server, and again by the page, because an installed app may open a copy that is days old. */
export function belowTheSky(table: Timetable, notices: Notice[], today: number): string {
  const day = table.day(today);
  return thisWeek(table, day) + announcements(notices, day);
}

export function isShowing(n: Notice, today: number): boolean {
  const date = toDate(today);
  return (!n.from || n.from <= date) && (!n.until || n.until >= date);
}

const NOTICE_SKY: Record<NoticeSky, { column: number; shift: number; light: string }> = {
  dawn: { column: 1, shift: -6, light: "radial-gradient(ellipse 60% 70% at 30% 104%,#ffd3a2cc,#ffd3a200)," },
  day: { column: 2, shift: -40, light: "radial-gradient(circle at 82% 46%,#fffbe8 0 17px,#fff3c4aa 19px,#fff0 110px)," },
  sunset: { column: 4, shift: 8, light: "radial-gradient(ellipse 60% 70% at 62% 104%,#ffb36bcc,#ffb36b00)," },
  night: { column: 5, shift: 70, light: "radial-gradient(circle at 80% 42%,#fbf6e6 0 16px,#fbf6e622 18px,#fff0 80px),radial-gradient(circle at 30% 60%,#fff 0 1px,#fff0 2px),radial-gradient(circle at 48% 34%,#fff 0 1.2px,#fff0 2px),radial-gradient(circle at 60% 74%,#fff 0 1px,#fff0 2px),radial-gradient(circle at 12% 80%,#fff 0 1px,#fff0 2px)," },
};

function announcements(list: Notice[], today: Day): string {
  const shown = list.filter((n) => isShowing(n, today.ms));
  if (!shown.length) return "";
  return `<section class="news"><h2>Announcements</h2><ul>${shown.map((n) => {
    const s = NOTICE_SKY[n.sky], sky = skyAt(today, today.at[s.column]! + s.shift).slice(0, 4);
    const lines = n.body.split(/\n{2,}/).filter(Boolean).map((p) => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`).join("");
    return `<li><div class="strip" style="background:${s.light}${gradient(sky, [0, 0.3, 0.72, 1])}"><span>${escape(n.label)}</span></div><h3>${escape(n.title)}</h3>${lines}</li>`;
  }).join("")}</ul></section>`;
}

function thisWeek(table: Timetable, today: Day): string {
  const friday = comingJumuah(table, today.ms), changes = comingChanges(table, today.ms);
  if (!friday && !changes.length) return "";
  const noon = skyAt(friday?.day ?? today, 740);
  const jumuah = friday
    ? `<div><h2>Jumu’ah</h2><p>${friday.date}</p></div><div><strong>${time12(friday.time)}<small>${friday.time < 720 ? "am" : "pm"}</small></strong><p>Dhuhr begins at ${time12(friday.day.begins[2]!)}</p></div>` : "";
  const list = changes.length
    ? `<div class="changes"><h3>Jama’ah times changing</h3><ul>${changes.map((c) => `<li><span>${formatDay(c.ms, { weekday: "long", day: "numeric", month: "short" })}</span><b>${c.name}</b><span><s>${time12(c.from)}</s> <b>${time12(c.to)}</b></span>${c.movesOn ? `<small>${MOVES_ON}</small>` : ""}</li>`).join("")}</ul></div>` : "";
  return `<section class="fri${friday && list ? " both" : ""}" aria-label="This week" style="background:${gradient(noon.slice(0, 2), [0, 1])}">${jumuah}${list}</section>`;
}
