import { Timetable, whatsNext, type Day, type Next } from "../shared/day.ts";
import { belowTheSky } from "../shared/below.ts";
import { escape } from "../shared/html.ts";
import { monthBody, monthHead, monthLinks, monthLook, pickMonth } from "../shared/month.ts";
import { onPath } from "../shared/path.ts";
import { gradient, paletteAt } from "../shared/sky.ts";
import type { Payload, Site } from "../shared/site.ts";
import { isRealDate, longDate, time12, toMs, ukClock } from "../shared/times.ts";
import { anotherDay, headline, hijriText, untilHtml, type Headline } from "../shared/words.ts";
import { readPayload } from "./db.ts";

/** What a page needs to know about a request. */
interface C {
  env: Env;
  req: { url: string; query(name: string): string | undefined };
}

interface Fill {
  title: string;
  description: string;
  main: string;
  footer?: string;
  /** Style for the root element: the colours of this moment, so the page never flashes. */
  style?: string;
  /** Whether the month page is in its light or its dark colours. */
  look?: "day" | "night";
  data?: Payload;
  status?: 200 | 404;
}

/** Takes a built page from the static files and writes its content into it. */
async function send(c: C, file: string, fill: Fill): Promise<Response> {
  const shell = await c.env.ASSETS.fetch(new URL(file, c.req.url));
  if (!shell.ok) throw new Error(`The page file ${file} is missing from the build (${shell.status})`);
  const title = escape(fill.title), description = escape(fill.description);
  const { origin, pathname } = new URL(c.req.url);
  const rewriter = new HTMLRewriter()
    .on("title", { element: (e) => void e.setInnerContent(fill.title) })
    .on("head", {
      element: (e) => void e.append(
        `<meta name="description" content="${description}"><link rel="canonical" href="${origin}${escape(pathname)}">` +
        `<meta property="og:title" content="${title}"><meta property="og:description" content="${description}">` +
        `<meta property="og:type" content="website"><meta property="og:image" content="${origin}/icons/share.png">` +
        `<meta name="twitter:card" content="summary_large_image">`, { html: true }),
    })
    .on("main", { element: (e) => void e.setInnerContent(fill.main, { html: true }) })
    .on("footer", { element: (e) => void e.setInnerContent(fill.footer ?? "", { html: true }) });
  if (fill.style) rewriter.on("html", { element: (e) => void e.setAttribute("style", fill.style!) });
  if (fill.look) rewriter.on("html", { element: (e) => void e.setAttribute("data-look", fill.look!) });
  if (fill.data) {
    // "<" is the one character that could end the script block early.
    const json = JSON.stringify(fill.data).replace(/</g, "\\u003c");
    rewriter.on("script#data", { element: (e) => void e.setInnerContent(json, { html: true }) });
  }
  return rewriter.transform(new Response(shell.body, {
    status: fill.status ?? 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
  }));
}

/* ---------- the scene, shared by Today and the TV ---------- */

interface Moment {
  table: Timetable;
  site: Site;
  day: Day;
  minutes: number;
  /** False when the visitor asked for another day than today. */
  live: boolean;
  next: Next | null;
  head: Headline;
}

function momentOf(payload: Payload, asked?: string): Moment {
  const table = new Timetable(payload), now = Date.now(), clock = ukClock(now);
  const ms = asked && isRealDate(asked) ? toMs(asked) : clock.day;
  const live = ms === clock.day, day = table.day(ms);
  const next = whatsNext(table, ms, clock.minutes, payload.site.quiet);
  return { table, site: payload.site, day, minutes: clock.minutes, live, next, head: live ? headline(table, next, ms, clock.minutes, now) : anotherDay(table, ms) };
}

const paletteStyle = (m: Moment): string => {
  const p = paletteAt(m.day, m.minutes, m.next?.kind !== "athan");
  return `color-scheme:${p.up ? "light" : "dark"};` + Object.entries(p.css).map(([k, v]) => `${k}:${v}`).join(";");
};

const nav = (here: string): string =>
  [["/", "Today"], ["/timetable", "Month"]].map(([href, name]) =>
    `<a href="${href}"${href === here ? ' aria-current="page"' : ""}>${name}</a>`).join("");

/** Only Today shows the logo. The name is written beside it, so it needs no words of its own for screen readers. */
const LOGO = `<img src="/logo.svg" alt="" width="32" height="32">`;

const bar = (site: Site, here: string): string =>
  `<header class="bar"><a class="name" href="/">${here === "/" ? LOGO : ""}<span>${escape(site.name)}</span></a><nav aria-label="Main">${nav(here)}</nav></header>`;

function timesTable(day: Day, next: Next | null, buttons: boolean): string {
  const on = next?.ahead === 0 ? next.i : -1;
  const row = (cls: string, title: string, cell: (i: number) => string, role = "cell"): string =>
    `<div role="row"><span role="rowheader"${title ? "" : ' class="e"'}>${title}</span>${[0, 1, 2, 3, 4, 5].map((i) =>
      `<div role="${role}" class="c ${cls}${i === on ? " on" : ""}" data-i="${i}">${cell(i)}</div>`).join("")}</div>`;
  const time = (t: number | null | undefined): string => (t == null ? "" : time12(t));
  return `<div class="times" role="table" aria-label="Prayer times" id="times">${
    row("hd", "", (i) => (buttons ? `<button type="button" data-go="${i}">${day.names[i]}</button>` : `<span>${day.names[i]}</span>`), "columnheader")}${
    row("be", "Begins", (i) => time(day.begins[i]))}${row("ja", "Jama’ah", (i) => time(day.jamaat[i]))}</div>`;
}

function scene(m: Moment, tv: boolean): string {
  const sky = paletteAt(m.day, m.minutes, true).stops;
  const clock = `${time12(m.minutes)}<small>${m.minutes < 720 ? "am" : "pm"}</small>`;
  return `<section class="hero" aria-label="${m.live ? "Today" : longDate(m.day.ms)}">
<div class="sky" id="sky" style="background:${gradient(sky)}"><canvas id="gl"></canvas><canvas id="stars"></canvas><div id="disc"></div></div>
<svg id="path" aria-hidden="true"></svg><svg id="town" aria-hidden="true" viewBox="0 0 2200 160" preserveAspectRatio="xMidYMax slice"></svg>
${tv ? "" : bar(m.site, "/")}
<div class="say">
${tv ? `<p class="clock" id="clock">${clock}</p>` : ""}
<div class="next"><h1><span id="what">${m.head.what}</span> <span id="until">${untilHtml(m.head)}</span></h1><p class="when" id="when">${m.head.detail}</p></div>
<div class="day"><p><b id="greg">${longDate(m.day.ms)}</b><span id="hijri">${hijriText(m.day.ms, m.site.hijriShift)}</span></p>
<svg id="moon" viewBox="-32 -32 64 64" role="img" aria-label="Tonight’s moon"></svg>
${tv ? "" : `<div class="step"><button type="button" id="before" data-s="‹" aria-label="Day before">Day before</button><button type="button" id="after" data-s="›" aria-label="Day after">Day after</button></div>`}</div>
</div>
<div class="arc" id="arc">${tv ? "" : `<input class="vh" id="scrub" type="range" min="0" max="1439" step="5" value="${Math.floor(m.minutes)}" aria-label="Time of day">`}
<div id="ring"></div>${tv ? "" : `<div id="at"></div><div class="go"><span id="drag"${onPath(m.table, m.day.ms, m.minutes) == null ? " hidden" : ""}>Drag the sun, or</span><button type="button" id="play">Play the day</button><button type="button" id="now" hidden>Back to now</button></div>`}</div>
<div class="land" id="land"><div id="pillar" hidden></div>${timesTable(m.day, m.next, !tv)}${tv ? `<p class="ticker" id="ticker"></p>` : ""}</div>
<svg id="under" aria-hidden="true"></svg>
</section>`;
}

/* ---------- Today ---------- */

function foot(site: Site): string {
  const phone = site.phone && `<a href="tel:${escape(site.phone.replace(/[^+\d]/g, ""))}">${escape(site.phone)}</a>`;
  const email = site.email && `<a href="mailto:${escape(site.email)}">${escape(site.email)}</a>`;
  const contact = [site.address && `<span>${escape(site.address)}</span>`, phone, email].filter(Boolean).join("");
  return `<div><b>${escape(site.name)}</b>${contact ? `<p class="contact">${contact}</p>` : ""}</div>
<div class="links"><a href="/tv">TV screen</a><button type="button" id="install" hidden>Install the app</button><p id="install-ios" hidden>To keep this on your phone, tap Share, then Add to Home Screen.</p></div>`;
}

const summary = (day: Day): string =>
  day.known
    ? `${longDate(day.ms)}: ` + [0, 2, 3, 4, 5].map((i) => `${day.names[i]} ${time12((day.jamaat[i] ?? day.begins[i])!, true)}`).join(", ") + "."
    : "Prayer and Jama’ah times.";

export async function todayPage(c: C): Promise<Response> {
  const payload = await readPayload(c.env.DB), m = momentOf(payload, c.req.query("date"));
  const today = m.table.day(ukClock(Date.now()).day);
  return send(c, "/", {
    title: `${payload.site.name}: prayer times today`,
    description: `Jama’ah times for ${summary(today)}`,
    style: paletteStyle(m),
    main: `${scene(m, false)}<div id="below">${belowTheSky(m.table, payload.notices, today.ms)}</div>`,
    footer: foot(payload.site),
    data: payload,
  });
}

/* ---------- Month ---------- */

const ARROW = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

export async function timetablePage(c: C): Promise<Response> {
  const payload = await readPayload(c.env.DB), table = new Timetable(payload), clock = ukClock(Date.now());
  const month = pickMonth(table, c.req.query("month") ?? null, clock.day), shift = payload.site.hijriShift;
  const { title, note } = monthHead(table, month, shift);
  return send(c, "/timetable", {
    title: `${title} timetable, ${payload.site.name}`,
    description: `Beginning and Jama’ah times for every day of ${title}.`,
    look: monthLook(table.day(clock.day), clock.minutes),
    main: `<div class="mhead"><svg id="town" aria-hidden="true" viewBox="0 20 2200 140" preserveAspectRatio="xMidYMax slice"></svg>${bar(payload.site, "/timetable")}
<div class="mtitle"><div><h1 id="mname">${title}</h1><p id="msub">${note}</p></div>
<div class="mnav"><button type="button" id="mprev" aria-label="Previous month">${ARROW("M15 5l-7 7 7 7")}</button><button type="button" id="mnext" aria-label="Next month">${ARROW("M9 5l7 7-7 7")}</button><button type="button" id="mtoday">Go to today</button><button type="button" id="mprint">Print</button></div></div>
<nav class="months" id="months" aria-label="Months">${monthLinks(table, month)}</nav></div>
<div class="mbody" id="mbody">${monthBody(table, month, clock.day, shift)}</div>`,
    footer: foot(payload.site),
    data: payload,
  });
}

/* ---------- TV ---------- */

export async function tvPage(c: C): Promise<Response> {
  const payload = await readPayload(c.env.DB), m = momentOf(payload);
  return send(c, "/tv", {
    title: `${payload.site.name} TV screen`,
    description: "Prayer times for the wall screen.",
    style: paletteStyle(m),
    main: scene(m, true) + `<div class="tvbar" id="tvbar"><a href="/">Leave TV screen</a><button type="button" id="full">Full screen</button></div>
<div class="quiet" role="status"><p id="quiet"></p><p>Please put your phone on silent</p></div>`,
    data: payload,
  });
}

/* ---------- the rest ---------- */

export async function notFoundPage(c: C): Promise<Response> {
  const payload = await readPayload(c.env.DB), m = momentOf(payload);
  return send(c, "/404", {
    title: `Page not found, ${payload.site.name}`,
    description: "This page doesn’t exist.",
    style: paletteStyle(m),
    main: `<div class="lost" style="background:${gradient(paletteAt(m.day, m.minutes, true).stops)}">${bar(payload.site, "")}<div><h1>There’s nothing here</h1><p>The page may have moved. <a href="/">See today’s prayer times</a></p></div></div>`,
    status: 404,
  });
}

/** The admin page is only a shell. Everything in it comes from /admin/api, which checks who is asking. */
export async function adminPage(c: C): Promise<Response> {
  const shell = await c.env.ASSETS.fetch(new URL("/admin", c.req.url));
  return new Response(shell.body, { headers: { "content-type": "text/html; charset=utf-8" } });
}

