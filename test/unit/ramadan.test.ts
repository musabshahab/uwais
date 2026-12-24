import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { ramadanPaper } from "../../src/client/ramadan-paper.ts";
import { plan } from "../../src/shared/check.ts";
import { COLUMNS, Timetable } from "../../src/shared/day.ts";
import { hijri } from "../../src/shared/hijri.ts";
import { isNew, monthLinks } from "../../src/shared/month.ts";
import { litMoon } from "../../src/shared/moon.ts";
import { eidText, fastText, isNewIn, moonArch, nextFast, ramadanBody, ramadanHead, ramadanOf, startOf } from "../../src/shared/ramadan.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { DEFAULT_SITE, type Site } from "../../src/shared/site.ts";
import { addDays, DAY_MS, formatDay, isFriday, pack, time12, toDate, toMs, type DayRow } from "../../src/shared/times.ts";

const FIRST = "2027-02-08", LAST = "2027-03-08", THIRTIETH = "2027-03-09";

/** The seed files, with the mosque's rule for Ramadan: Fajr 20 and Maghrib 10 minutes after they begin. */
const rows = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches).rows
  .map((r) => (r.date >= FIRST && r.date <= LAST ? { ...r, fajr_jamaat: r.fajr + 20, maghrib_jamaat: r.maghrib + 10 } : r));
const timetable = (days: DayRow[]): Timetable => new Timetable({ days: days.map(pack) });
const table = timetable(rows);
const changed = (date: string, change: Partial<DayRow>): Timetable => timetable(rows.map((r) => (r.date === date ? { ...r, ...change } : r)));
const without = (...dates: string[]): Timetable => timetable(rows.filter((r) => !dates.includes(r.date)));
/** Some days with the same times, in any year. */
const plainDays = (from: string, count: number): Timetable => timetable(Array.from({ length: count }, (_, n) => ({ ...rows[0]!, date: addDays(from, n) })));

const NOW = toMs("2026-12-23");
/** `chosen` is the first day as the office has set it. */
const ramadan = (on = table, today = "2026-12-23", chosen = "") => ramadanOf(on, toMs(today), chosen);
const plain = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const bodyRows = (html: string): string[] => html.split("<tbody>")[1]!.split("</tbody>")[0]!.split("</tr>").map((row) => row.trim()).filter(Boolean);
const times = (html: string): string[] => [...html.matchAll(/\b\d{1,2}:\d\d\b/g)].map(([t]) => t);
const body = (on = table, today = "2026-12-23", chosen = ""): string => ramadanBody(on, ramadan(on, today, chosen), toMs(today));
const sheet = (on = table, today = "2026-12-23", site: Partial<Site> = {}): string =>
  ramadanPaper(on, ramadan(on, today)!, toMs(today), { ...DEFAULT_SITE, ...site }, "uwaisfoundation.com");

describe("which Ramadan", () => {
  test("is the next one, and has every day of it with a 30th", () => {
    const { year, start, fasts } = ramadan()!;
    expect([year, toDate(start), fasts.length]).toEqual([1448, FIRST, 30]);
    fasts.forEach(({ n, day }, at) => expect([n, toDate(day.ms)]).toEqual([at + 1, addDays(FIRST, at)]));
    expect(toDate(fasts[29]!.day.ms)).toBe(THIRTIETH);
  });

  test("stays until the day after the 30th, whenever the timetable has no later one", () => {
    for (const today of ["2026-12-22", "2027-01-31", FIRST, "2027-02-20", LAST, THIRTIETH, "2027-03-10", "2027-08-01", "2027-12-31"]) expect(ramadan(table, today)?.year, today).toBe(1448);
  });

  test("makes way for the next one when visitors can turn to its year", () => {
    const days = [...rows, ...Array.from({ length: 90 }, (_, n) => ({ ...rows[0]!, date: addDays("2028-01-01", n) }))], more = timetable(days);
    for (const today of [LAST, THIRTIETH, "2027-03-11", "2027-11-30"]) expect(ramadan(more, today)?.year, today).toBe(1448);
    expect(ramadan(more, "2027-12-01")).toMatchObject({ year: 1449, start: toMs("2028-01-28") });
    // As the server sends it: without the last one from May, and so without any until December.
    const autumn = timetable(days.filter(({ date }) => date >= "2027-09-01"));
    expect([ramadan(autumn, "2027-11-30"), ramadan(autumn, "2027-12-01")?.year]).toEqual([null, 1449]);
    // Two in one year, 2030, and the second goes on into the next.
    const two = plainDays("2030-01-01", 730);
    expect(ramadan(two, "2030-03-01")).toMatchObject({ year: 1452, start: toMs("2030-12-26") });
    expect(ramadan(two, "2030-03-01")!.fasts).toHaveLength(30);
  });

  test("begins on its first day in each of the next thirty years, from any day of the year", () => {
    for (let ms = toMs("2027-01-01"); ms < toMs("2056-01-01"); ms += 11 * DAY_MS) {
      const { start } = startOf(ms, "");
      expect(hijri(start), toDate(ms)).toMatchObject({ day: 1, month: "Ramadan" });
      // Not over yet, and not a year too late.
      expect(start + 30 * DAY_MS, toDate(ms)).toBeGreaterThanOrEqual(ms);
      expect(start - ms, toDate(ms)).toBeLessThan(356 * DAY_MS);
    }
  });

  test("starts on another day when the office says so, for that Ramadan only", () => {
    const more = timetable([...rows, ...Array.from({ length: 90 }, (_, n) => ({ ...rows[0]!, date: addDays("2028-01-01", n) }))]);
    for (const [chosen, last] of [["2027-02-07", "2027-03-08"], ["2027-02-09", "2027-03-10"]] as const) {
      // Before it, in it, and on its 30th.
      for (const today of ["2026-12-23", FIRST, "2027-02-20", last]) expect(ramadan(more, today, chosen), today).toMatchObject({ year: 1448, start: toMs(chosen) });
      expect(ramadan(more, "2027-12-01", chosen)).toMatchObject({ year: 1449, start: toMs("2028-01-28") });
      expect(startOf(toMs(last), chosen)).toEqual({ calculated: toMs(FIRST), start: toMs(chosen) });
      expect(startOf(toMs(addDays(last, 1)), chosen)).toEqual({ calculated: toMs("2028-01-28"), start: toMs("2028-01-28") });
    }
    // What was chosen for another year, or can't be right, counts for nothing.
    for (const chosen of ["2026-02-19", "2027-02-20"]) expect(ramadan(more, "2026-12-23", chosen)!.start, chosen).toBe(toMs(FIRST));
    // A page from before there was this choice.
    expect(ramadanOf(table, NOW, undefined as unknown as string)!.start).toBe(toMs(FIRST));
  });

  test("goes when the timetable no longer goes back to its first day, instead of losing its days one month at a time", () => {
    const from = (date: string): Timetable => timetable(rows.filter((r) => r.date >= date));
    // What the server sends until the end of April, and from May.
    expect(ramadan(from("2027-02-01"), "2027-04-30")!.fasts).toHaveLength(30);
    expect(ramadan(from("2027-03-01"), "2027-05-01")).toBeNull();
    expect(ramadan(from("2027-03-01"), "2027-05-01", "2027-02-09")).toBeNull();
  });

  test("is none when the timetable has none of its days", () => {
    expect(ramadan(timetable([]))).toBeNull();
    expect(ramadan(plainDays("2027-04-01", 60), "2027-04-10")).toBeNull();
    expect(ramadanHead(null, NOW)).toEqual({ title: "Ramadan", note: "" });
    expect(plain(ramadanBody(table, null, NOW))).toBe("There are no times for Ramadan yet.");
  });

  test("may be there in part", () => {
    const some = ramadan(without(FIRST, "2027-02-20"))!;
    expect([toDate(some.start), some.fasts.length, some.fasts[0]!.n]).toEqual([FIRST, 28, 2]);
    expect(some.fasts.map(({ n }) => n)).not.toContain(13);
  });
});

describe("the 30th", () => {
  const thirtieth = (on = table) => ramadan(on)!.fasts[29]!.day;

  test("has no Jama’ah times while the timetable has those of an ordinary day for it", () => {
    expect(thirtieth().jamaat).toEqual([null, null, null, null, null, null]);
    expect(thirtieth().begins).toEqual(table.day(toMs(THIRTIETH)).begins);
    expect(times(bodyRows(body())[29]!)).toHaveLength(6);
  });

  test("has them once the office has given it the times of Ramadan", () => {
    const { fajr, maghrib } = rows.find(({ date }) => date === THIRTIETH)!;
    const set = changed(THIRTIETH, { fajr_jamaat: fajr + 20, maghrib_jamaat: maghrib + 10 });
    expect(thirtieth(set).jamaat).toEqual(set.day(toMs(THIRTIETH)).jamaat);
    expect(times(bodyRows(body(set))[29]!)).toHaveLength(11);
    // It is the 28th that it has to go on from: when Ramadan starts a day later, the 29th has the times of an ordinary day too.
    expect(ramadan(table, "2026-12-23", "2027-02-09")!.fasts[29]!.day.jamaat.every((m) => m === null)).toBe(true);
    // Half of it isn't enough.
    expect(thirtieth(changed(THIRTIETH, { fajr_jamaat: fajr + 20 })).jamaat.every((m) => m === null)).toBe(true);
  });

  test("is only there if the moon isn’t seen", () => {
    expect(eidText(ramadan()!, toMs(LAST))).toBe("Tuesday 9 March, or Wednesday 10 March if the moon isn’t seen on Monday evening");
    expect(eidText(ramadan()!, toMs(THIRTIETH))).toBe("Tuesday 9 March, or Wednesday 10 March if the moon wasn’t seen on Monday evening");
    expect(plain(bodyRows(body())[29]!)).toMatch(/^30 or Eid Tue 9 Mar /);
    expect(bodyRows(body()).filter((row) => row.includes("or Eid"))).toHaveLength(1);
  });
});

describe("the top of the page", () => {
  test("has the dates, which depend on the moon until it has begun", () => {
    const head = (today: string, on = table) => ramadanHead(ramadan(on, today), toMs(today));
    expect(head("2027-02-07")).toEqual({ title: "Ramadan 1448", note: "8 February to 8 March 2027, depending on the moon" });
    expect(head(FIRST)).toEqual({ title: "Ramadan 1448", note: "8 February to 8 March 2027" });
    expect(head("2030-12-01", plainDays("2030-12-01", 90)).note).toBe("26 December 2030 to 23 January 2031, depending on the moon");
  });

  test("has the fast that is on, and from Isha the next one", () => {
    const when = (today: string, time: string, on = table) => {
      const [h, m] = time.split(":").map(Number), next = nextFast(ramadan(on, today)!, toMs(today), h! * 60 + m!);
      return next && `${next.when}: ${time12(next.fast.day.begins[0]!)}, ${time12(next.fast.day.begins[4]!)}`;
    };
    expect(when("2026-12-23", "12:00")).toBe("First fast, Monday 8 February: 6:06, 4:59");
    expect(when("2027-02-07", "12:00")).toBe("Tomorrow, 1 Ramadan: 6:06, 4:59");
    expect(when("2027-02-19", "03:00")).toBe("Today, 12 Ramadan: 5:43, 5:23");
    // Isha begins at 6:49.
    expect(when("2027-02-19", "18:48")).toBe("Today, 12 Ramadan: 5:43, 5:23");
    expect(when("2027-02-19", "18:49")).toBe("Tomorrow, 13 Ramadan: 5:41, 5:25");
    expect(when(LAST, "21:00")).toBe("Tomorrow, if the moon isn’t seen: 5:02, 5:59");
    expect(when(THIRTIETH, "08:00")).toBe("Today, if the moon wasn’t seen: 5:02, 5:59");
    expect(when(THIRTIETH, "21:00")).toBeNull();
    expect(when("2027-06-01", "12:00")).toBeNull();
    // Before a timetable that starts in the middle of it.
    expect(when("2027-01-31", "12:00", without(FIRST))).toBe("Tuesday 9 February: 6:04, 5:02");
    expect(fastText(null)).toBe("");
  });

  test("has a moon for each day, and marks the one that is on", () => {
    const moons = (now: number | null): string[] => moonArch(ramadan()!, now).match(/<g .*?<\/g>/g)!;
    expect(moons(12)).toHaveLength(30);
    expect(moons(12).map((moon) => /class="(\w+)"/.exec(moon)?.[1] ?? "")).toEqual([...Array(11).fill("gone"), "on", ...Array(18).fill("")]);
    expect(moons(null).join("")).not.toContain("class");
    expect(moons(12).join("")).not.toContain("NaN");
  });
});

test("the moon grows to the right until the middle of the month, and is full then", () => {
  /** How much of the disc is lit, and on which side, from the two arcs of its shape. */
  const lit = (date: string): [part: number, side: string] => {
    const [, outside, inner, inside] = /^M0 -10A10 10 0 0 ([01]) 0 10A([\d.]+) 10 0 0 ([01]) 0 -10Z$/.exec(litMoon(toMs(date), 10))!;
    return [(outside === inside ? 1 + Number(inner) / 10 : 1 - Number(inner) / 10) / 2, outside === "1" ? "right" : "left"];
  };
  // In 2027 it was new on 6 February at 15:56, in its first quarter on the 14th, full on the 20th and in its last quarter on the 28th.
  expect(lit("2027-02-07")[0]).toBeLessThan(0.02);
  expect(lit("2027-02-14")[1]).toBe("right");
  expect(lit("2027-02-14")[0]).toBeCloseTo(0.5, 0);
  expect(lit("2027-02-20")[0]).toBeGreaterThan(0.98);
  expect(lit("2027-02-28")[1]).toBe("left");
  expect(Math.abs(lit("2027-02-28")[0] - 0.5)).toBeLessThan(0.12);
});

describe("the calendar", () => {
  test("has every time of every day", () => {
    const written = bodyRows(body());
    expect(written).toHaveLength(30);
    ramadan()!.fasts.forEach(({ n, day }, at) => {
      const row = plain(written[at]!.replace(/<i class="vh">.*?<\/i>/g, "")), date = formatDay(day.ms, { weekday: "short", day: "numeric", month: "short" });
      expect(row).toMatch(new RegExp(`^${n} (or Eid )?${date} ${date} `));
      expect(times(row), toDate(day.ms)).toEqual(COLUMNS.flatMap((i) => [day.begins[i], day.jamaat[i]]).filter((m) => m != null).map((m) => time12(m!)));
      expect(row.includes("Jumu’ah"), toDate(day.ms)).toBe(isFriday(day.ms));
      expect(written[at]).toContain(`href="/?date=${toDate(day.ms)}"`);
    });
  });

  test("says what the two times of a fast are, also to screen readers", () => {
    expect(plain(body().split("<thead>")[1]!.split("</thead>")[0]!)).toBe("Ramadan Date Suhoor ends Fajr Suhoor ends Jama’ah Sunrise Dhuhr Begins Jama’ah Asr Begins Jama’ah Iftar Maghrib Iftar Jama’ah Isha Begins Jama’ah");
    expect(plain(bodyRows(body())[0]!)).toContain("Suhoor ends 6:06 Jama’ah 6:26 7:41");
    expect(plain(bodyRows(body())[0]!)).toContain("Iftar 4:59 Jama’ah 5:09");
    // The gold can't be heard.
    const { jamaat } = table.day(toMs("2027-02-17")), later = changed("2027-02-17", { isha_jamaat: jamaat[5]! + 15 });
    expect(plain(bodyRows(body(later))[9]!)).toContain(`new Jama’ah ${time12(jamaat[5]! + 15)}`);
  });

  test("marks a new Jama’ah time, but never on the first day, or for moving with the sun", () => {
    const days = ramadan()!, marked = (on = table) => days.fasts.flatMap(({ day }) => COLUMNS.filter((i) => isNewIn(on, days, on.day(day.ms), i)).map((i) => `${toDate(day.ms)} ${day.names[i]}`));
    expect(isNew(table, table.day(toMs(FIRST)), 0)).toBe(true);
    expect(marked().filter((t) => t.startsWith(FIRST) || /Fajr|Maghrib/.test(t))).toEqual([`${THIRTIETH} Fajr`]);
    // That one is an ordinary day's, so it isn't written.
    const gold = [...body().matchAll(/class="ja new"/g)].length;
    expect(gold).toBe(marked().length - 1);
    expect(gold).toBeGreaterThan(1);
    expect(marked(changed("2027-02-17", { isha_jamaat: 1200 }))).toEqual(expect.arrayContaining(["2027-02-17 Isha", "2027-02-18 Isha"]));
    // In a year in which the first day still has the old Fajr, the month calls the second new, but here it is one of many.
    const old = table.day(toMs(FIRST)).jamaat[0]!, same = timetable(rows.map((r) => (r.date < FIRST ? { ...r, fajr_jamaat: old } : r))), second = addDays(FIRST, 1);
    expect([FIRST, second].map((date) => isNew(same, same.day(toMs(date)), 0))).toEqual([false, true]);
    expect(marked(same)).toEqual(marked());
    // Any other new time on the second day is one.
    expect(marked(changed(second, { fajr_jamaat: old + 5, isha_jamaat: 1200 }))).toEqual(expect.arrayContaining([`${second} Fajr`, `${second} Isha`]));
  });

  test("ends its lanes only where times are missing", () => {
    const lanes = (row: string): string[] => [...row.matchAll(/<i class="lane( fast)?( s)?( e)?">/g)].map(([, fast, starts, ends]) => `${fast ? "f" : "j"}${starts ? "s" : ""}${ends ? "e" : ""}`);
    const all = bodyRows(body()).map(lanes), middle = ["f", "j", "j", "j", "f", "j", "j"];
    expect(all[0]).toEqual(middle.map((l) => l + "s"));
    for (const row of all.slice(1, 28)) expect(row).toEqual(middle);
    expect(all.slice(28)).toEqual([middle.map((l) => (l === "j" ? "je" : l)), ["fe", "fe"]]);
    const gap = bodyRows(body(without("2027-02-20"))).map(lanes);
    expect(gap.slice(11, 13)).toEqual([middle.map((l) => l + "e"), middle.map((l) => l + "s")]);
  });

  test("marks today, and counts the days before it as past", () => {
    const today = bodyRows(body(table, "2027-02-19"));
    expect(today.filter((row) => row.includes('id="today-row"')).map(plain)).toEqual([expect.stringMatching(/^12 Today Today Fri 19 Feb /)]);
    expect(today.filter((row) => row.includes(" past"))).toHaveLength(11);
    expect(today[11]).toContain('href="/"');
    expect(body()).not.toContain("today-row");
  });

  test("tells how long after the start the Jama’ah is, only while that is true of every day", () => {
    const note = (on: Timetable): string => plain(body(on).split('<p class="mnote">')[1]!);
    expect(note(table)).toMatch(/^\d+:\d\d is a new Jama’ah time\. Fajr Jama’ah is 20 minutes after Suhoor ends\. Maghrib Jama’ah is 10 minutes after Iftar\. Choose a date to open that day\.$/);
    const { fajr } = rows.find(({ date }) => date === "2027-02-17")!;
    expect(note(changed("2027-02-17", { fajr_jamaat: fajr + 25 }))).not.toContain("Fajr Jama’ah is");
    expect(note(changed("2027-02-17", { maghrib_jamaat: null }))).not.toContain("Maghrib Jama’ah is");
    expect(body(plainDays("2027-02-01", 60))).not.toContain("is a new Jama’ah time");
  });

  test("says what is missing", () => {
    const none = { fajr_jamaat: null, dhuhr_jamaat: null, asr_jamaat: null, maghrib_jamaat: null, isha_jamaat: null, jumuah: null };
    expect(body()).not.toContain("added yet");
    expect(body(changed("2027-02-17", { isha_jamaat: null }))).toContain("Some Jama’ah times haven’t been added yet. ");
    expect(body(timetable(rows.map((r) => ({ ...r, ...none }))))).toContain("The Jama’ah times haven’t been added yet. ");
    // The timetable ends in the middle of it.
    const cut = timetable(rows.filter((r) => r.date <= "2027-02-28"));
    expect(body(cut)).toContain("Some days haven’t been added yet. ");
    expect(plain(sheet(cut))).toContain("Some days haven’t been added yet");
  });
});

describe("the printed calendar", () => {
  test("has every time of every day on one sheet, and what the page says about them", () => {
    const html = sheet(), written = bodyRows(html);
    expect(written).toHaveLength(31);
    ramadan()!.fasts.forEach(({ n, day }, at) => {
      expect(plain(written[at]!)).toMatch(new RegExp(`^${n} ${formatDay(day.ms, { weekday: "short" })} ${new Date(day.ms).getUTCDate()} `));
      expect(times(plain(written[at]!)), toDate(day.ms)).toEqual(COLUMNS.flatMap((i) => [day.begins[i], day.jamaat[i]]).filter((m) => m != null).map((m) => time12(m!)));
      expect([...written[at]!.matchAll(/p-new/g)].length).toBe(COLUMNS.filter((i) => day.jamaat[i] != null && isNewIn(table, ramadan()!, day, i)).length);
    });
    expect(plain(written[30]!)).toBe("Eid al-Fitr is on Tuesday 9 March, or Wednesday 10 March if the moon isn’t seen on Monday evening");
    expect(plain(html.split('<p class="p-month">')[1]!.split("</p>")[0]!)).toBe("Ramadan 1448");
    expect(plain(html.split('<p class="p-hijri">')[1]!.split("</p>")[0]!)).toBe("8 February to 8 March 2027, depending on the moon");
    const foot = plain(html.split('<div class="p-foot">')[1]!);
    for (const line of ["A new Jama’ah time starts on this day", "Jumu’ah is at 12:45 every Friday", "Fajr Jama’ah is 20 minutes after Suhoor ends", "Maghrib Jama’ah is 10 minutes after Iftar", "uwaisfoundation.com"]) expect(foot).toContain(line);
    expect(foot).not.toContain("haven’t been added");
  });

  test("names the two times of a fast, and tells how long the fasts are", () => {
    expect(plain(sheet().split("<thead>")[1]!.split("</thead>")[0]!)).toBe("Fajr Sunrise Dhuhr Asr Maghrib Isha Ramadan Date Suhoor ends Jama’ah Begins Jama’ah Begins Jama’ah Iftar Jama’ah Begins Jama’ah");
    // From 6:06 to 4:59, and from 5:04 to 5:57.
    expect(sheet()).toContain("The fasts grow from 10 hours 53 minutes to 12 hours 53 minutes");
    expect(sheet(plainDays("2027-02-01", 60))).toContain("Every fast is ");
    expect(sheet().match(/<g class="p-moons">.*?<g transform="translate\([\d.]+ [\d.]+\) scale/s)![0].match(/<circle/g)).toHaveLength(30);
  });

  test("gives the rows room, also with an address on it, and says what is missing", () => {
    const row = (html: string): number => Number(/--row:([\d.]+)mm/.exec(html)![1]);
    const contact = { address: "12 Example Road, Example Town, Leicester LE5 0AA", phone: "0116 496 0000", email: "office@example.org" };
    for (const html of [sheet(), sheet(table, "2027-02-19", contact), sheet(without(FIRST, "2027-02-20")), sheet(plainDays("2027-03-05", 20), "2027-03-05")]) {
      expect(row(html)).toBeGreaterThan(5.2);
      expect(html).not.toMatch(/null|NaN|undefined|Infinity/);
    }
    expect(plain(sheet(changed("2027-02-17", { isha_jamaat: null })))).toContain("Some Jama’ah times haven’t been added yet");
    expect(sheet(table, "2026-12-23", { name: "A & B <i>", address: "<b>" })).toContain("A &amp; B &lt;i&gt;");
  });

  test("doesn’t name Jumu’ah on a 30th that is a Friday, as long as its time isn’t known", () => {
    const winter = (thirtieth: number): Timetable => timetable(Array.from({ length: 60 }, (_, n) => {
      const date = addDays("2030-12-26", n), friday = isFriday(toMs(date));
      return { ...rows[0]!, date, jumuah: friday ? 765 : null, ...(date === "2031-01-24" ? { fajr_jamaat: thirtieth } : {}) };
    }));
    const last = (on: Timetable): string => plain(bodyRows(sheet(on, "2031-01-10"))[29]!), usual = rows[0]!.fajr_jamaat!;
    expect(last(winter(usual))).toMatch(/^30 Fri 24 or Eid .*12:45 Jumu’ah/);
    expect(last(winter(usual + 15))).toMatch(/^30 Fri 24 or Eid /);
    expect(last(winter(usual + 15))).not.toContain("Jumu’ah");
  });
});

test("the row of months has Ramadan after the month it starts in", () => {
  const links = (open: number | "ramadan", start: number | null): string[] => [...monthLinks(table, open, NOW, start).matchAll(/<a href="(.*?)".*?<\/a>/g)].map(([link, href]) => `${plain(link)} ${href}${link.includes("aria-current") ? " open" : ""}`);
  expect(links("ramadan", ramadan()!.start).slice(1, 5)).toEqual(["Jan 2027 /timetable?month=2027-01", "Feb /timetable?month=2027-02", "Ramadan /ramadan open", "Mar /timetable?month=2027-03"]);
  expect(links(toMs("2027-02-01"), ramadan()!.start).filter((link) => link.endsWith("open"))).toEqual(["Feb /timetable?month=2027-02 open"]);
  expect(links("ramadan", null).join()).not.toContain("Ramadan");
  expect(links("ramadan", ramadan()!.start)).toHaveLength(14);
});
