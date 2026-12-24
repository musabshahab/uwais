import { Timetable, whatsNext, type Day, type Next } from "../shared/day.ts";
import { belowTheSky } from "../shared/below.ts";
import { escape } from "../shared/html.ts";
import { monthBody, monthHead, monthLinks, monthLook, monthPath, pickMonth } from "../shared/month.ts";
import { fastText, moonArch, nextFast, ramadanBody, ramadanHead, ramadanOf } from "../shared/ramadan.ts";
import { gradient, paletteAt } from "../shared/sky.ts";
import type { Payload, Site } from "../shared/site.ts";
import { isRealDate, longDate, time12, toMs, ukClock, type Minutes } from "../shared/times.ts";
import { anotherDay, headline, hijriText, jumuahAhead, untilHtml, type Headline } from "../shared/words.ts";
import { readPayload } from "./db.ts";

/** What a page needs to know about a request. */
interface C {
  env: Env;
  req: { url: string; query(name: string): string | undefined };
}

interface Fill {
  title: string;
  description: string;
  /** What a shared link says, when that isn’t the title and description. Chats keep it for good, so it can’t hold today’s times. */
  shared?: { title: string; description: string };
  /** The page's own address, when what it shows depends on more than the path. */
  path?: string;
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
  const { title, description } = fill.shared ?? fill;
  const { origin, pathname } = new URL(c.req.url), address = origin + escape(fill.path ?? pathname);
  const rewriter = new HTMLRewriter()
    .on("title", { element: (e) => void e.setInnerContent(fill.title) })
    .on("head", {
      element: (e) => void e.append(
        `<meta name="description" content="${escape(fill.description)}"><link rel="canonical" href="${address}">` +
        `<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">` +
        `<meta property="og:type" content="website"><meta property="og:url" content="${address}">` +
        `<meta property="og:image" content="${origin}/icons/link-preview.png">` +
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

/** Shown on touch screens only, with the sign for sharing that the device itself uses: see site.css. */
const SHARE = `<button type="button" id="share" aria-label="Share" title="Share"><svg class="apple" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9.5H6.5A1.5 1.5 0 0 0 5 11v8.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V11a1.5 1.5 0 0 0-1.5-1.5H16M12 15V3M8.5 6.3 12 2.8l3.5 3.5"/></svg><svg class="other" viewBox="0 0 24 24" aria-hidden="true"><circle cx="6.1" cy="12" r="2.7"/><circle cx="17.9" cy="5.3" r="2.7"/><circle cx="17.9" cy="18.7" r="2.7"/><path d="M8.4 10.7l7.2-4.1M8.4 13.3l7.2 4.1"/></svg></button>`;

const bar = (site: Site, here: string): string =>
  `<header class="bar"><a class="name" href="/">${here === "/" ? LOGO : ""}<span>${escape(site.name)}</span></a><nav aria-label="Main">${nav(here)}</nav>${here ? SHARE : ""}</header>`;

/** The TV has a column for Jumu’ah too, which board.ts fills in. */
function timesTable(day: Day, next: Next | null, tv: boolean, jumuah: Minutes | null): string {
  const on = next?.ahead === 0 ? next.i : -1;
  const row = (cls: string, title: string, cell: (i: number) => string, last: string, role = "cell"): string =>
    `<div role="row"><span role="rowheader"${title ? "" : ' class="e"'}>${title}</span>${[0, 1, 2, 3, 4, 5].map((i) =>
      `<div role="${role}" class="c ${cls}${i === on ? " on" : ""}" data-i="${i}">${cell(i)}</div>`).join("")}${
      tv ? `<div role="${role}" class="c ${cls} jumuah">${last}</div>` : ""}</div>`;
  const time = (t: number | null | undefined): string => (t == null ? "" : time12(t));
  return `<div class="times${jumuah == null ? "" : " seven"}" role="table" aria-label="Prayer times" id="times">${
    row("hd", "", (i) => `<span>${day.names[i]}</span>`, "<span>Jumu’ah</span>", "columnheader")}${
    row("be", "Begins", (i) => time(day.begins[i]), "Friday")}${row("ja", "Jama’ah", (i) => time(day.jamaat[i]), time(jumuah))}</div>`;
}

function scene(m: Moment, tv: boolean): string {
  const sky = paletteAt(m.day, m.minutes, true).stops;
  const clock = `${time12(m.minutes)}<small>${m.minutes < 720 ? "am" : "pm"}</small>`;
  return `<section class="hero" aria-label="${m.live ? "Today" : longDate(m.day.ms)}">
<div class="sky" id="sky" style="background:${gradient(sky)}"><canvas id="gl"></canvas><canvas id="stars"></canvas>${tv ? "" : `<div id="twinkle" hidden></div>`}<div id="disc"></div>${tv ? "" : `<canvas id="alive"></canvas>`}</div>
<svg id="town" aria-hidden="true" viewBox="0 0 2200 160" preserveAspectRatio="xMidYMax slice"></svg>
${tv ? "" : bar(m.site, "/")}
<div class="say">
${tv ? `<p class="clock" id="clock">${clock}</p>` : ""}
<div class="next"><h1><span id="what">${m.head.what}</span> <span id="until">${untilHtml(m.head)}</span></h1><p class="when" id="when">${m.head.detail}</p>${tv ? "" : `<button type="button" id="back"${m.live ? " hidden" : ""}>Back to today</button>`}</div>
<div class="day"><p><b id="greg">${longDate(m.day.ms)}</b><span id="hijri">${hijriText(m.day.ms, m.site.hijriShift)}</span></p>
<svg id="moon" viewBox="-32 -32 64 64" role="img" aria-label="Tonight’s moon"></svg>
${tv ? "" : `<div class="step"><button type="button" id="before" data-s="‹" aria-label="Day before">Day before</button><button type="button" id="after" data-s="›" aria-label="Day after">Day after</button></div>`}</div>
</div>
<div class="land" id="land"><div id="pillar" hidden></div>${timesTable(m.day, m.next, tv, tv ? jumuahAhead(m.table, m.day.ms) : null)}${tv ? `<p class="ticker" id="ticker"></p>` : ""}</div>
</section>`;
}

/* ---------- Today ---------- */

const TV = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="12.5" rx="2"/><path d="M8.5 20.5h7"/></svg>`;
const PHONE = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="2" width="13" height="20" rx="2.8"/><path d="M12 6.3V14M8.9 11.1l3.1 3.1 3.1-3.1M10.2 18.3h3.6"/></svg>`;

function foot(site: Site): string {
  const phone = site.phone && `<a href="tel:${escape(site.phone.replace(/[^+\d]/g, ""))}">${escape(site.phone)}</a>`;
  const email = site.email && `<a href="mailto:${escape(site.email)}">${escape(site.email)}</a>`;
  const contact = [site.address && `<span>${escape(site.address)}</span>`, phone, email].filter(Boolean).join("");
  return `<div><b>${escape(site.name)}</b>${contact ? `<p class="contact">${contact}</p>` : ""}</div>
<div class="links"><a href="/tv" aria-label="TV screen" title="TV screen">${TV}</a><button type="button" id="install" aria-label="Install the app" title="Install the app" hidden>${PHONE}</button></div>`;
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
    shared: { title: payload.site.name, description: "Daily prayer and Jama’ah times, live on your phone." },
    style: paletteStyle(m),
    main: `${scene(m, false)}<div id="below">${belowTheSky(m.table, payload.notices, today.ms)}</div>`,
    footer: foot(payload.site),
    data: payload,
  });
}

/* ---------- Month ---------- */

const ARROW = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

/** The sky on top of a month: its name, its buttons and the way to every other month. */
const monthTop = (site: Site, title: string, note: string, buttons: string, links: string, below = ""): string =>
  `<div class="mhead"><svg id="town" aria-hidden="true" viewBox="0 20 2200 140" preserveAspectRatio="xMidYMax slice"></svg>${bar(site, "/timetable")}
<div class="mtitle"><div><h1 id="mname">${title}</h1><p id="msub">${note}</p></div>
<div class="mnav">${buttons}<button type="button" id="mprint">Print</button></div></div>
<nav class="months" id="months" aria-label="Months">${links}</nav>${below}</div>`;

export async function timetablePage(c: C): Promise<Response> {
  const payload = await readPayload(c.env.DB), table = new Timetable(payload), clock = ukClock(Date.now());
  const month = pickMonth(table, c.req.query("month") ?? null, clock.day), shift = payload.site.hijriShift;
  const { title, note } = monthHead(table, month, shift);
  const buttons = `<button type="button" id="mprev" aria-label="Previous month">${ARROW("M15 5l-7 7 7 7")}</button><button type="button" id="mnext" aria-label="Next month">${ARROW("M9 5l7 7-7 7")}</button><button type="button" id="mtoday">Go to today</button>`;
  return send(c, "/timetable", {
    title: `${title} timetable, ${payload.site.name}`,
    description: `Beginning and Jama’ah times for every day of ${title}.`,
    path: monthPath(month, clock.day),
    look: monthLook(table.day(clock.day), clock.minutes),
    main: `${monthTop(payload.site, title, note, buttons, monthLinks(table, month, clock.day, ramadanOf(table, clock.day, payload.site.ramadan)?.start ?? null))}
<div class="mbody" id="mbody">${monthBody(table, month, clock.day, shift)}</div>`,
    footer: foot(payload.site),
    data: payload,
  });
}

/* ---------- Ramadan ---------- */

export async function ramadanPage(c: C): Promise<Response> {
  const payload = await readPayload(c.env.DB), table = new Timetable(payload), { day: today, minutes } = ukClock(Date.now());
  const ramadan = ramadanOf(table, today, payload.site.ramadan), next = ramadan && nextFast(ramadan, today, minutes), { title, note } = ramadanHead(ramadan, today);
  return send(c, "/ramadan", {
    title: `${title} timetable, ${payload.site.name}`,
    description: `The end of Suhoor, Iftar and the Jama’ah times for every day of ${title}.`,
    look: monthLook(table.day(today), minutes),
    main: `${monthTop(payload.site, title, note, `<button type="button" id="mtoday" hidden>Go to today</button>`, monthLinks(table, "ramadan", today, ramadan?.start ?? null),
      `<svg class="moons" id="moons" aria-hidden="true" viewBox="0 0 1120 160">${ramadan ? moonArch(ramadan, next?.fast.n ?? null) : ""}</svg><div class="fasting" id="fasting">${fastText(next)}</div>`)}
<div class="mbody" id="mbody">${ramadanBody(table, ramadan, today)}</div>`,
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

