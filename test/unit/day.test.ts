import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { plan } from "../../src/shared/check.ts";
import { belowTheSky } from "../../src/shared/below.ts";
import { changeLines, comingChanges } from "../../src/shared/coming.ts";
import { Timetable, whatsNext } from "../../src/shared/day.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { DAY_MS, instant, isFriday, pack, toDate, toMs, ukClock, type DayRow } from "../../src/shared/times.ts";
import { comingJumuah, headline, hijriText, wait, type Wait } from "../../src/shared/words.ts";

const rows = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches).rows;
const timetable = (days: DayRow[]): Timetable => new Timetable({ days: days.map(pack) });
const table = timetable(rows);
const QUIET = 10;

const at = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const changed = (date: string, change: Partial<DayRow>): DayRow[] => rows.map((r) => (r.date === date ? { ...r, ...change } : r));

/** What the page says at a time of a day, as one line. */
function says(date: string, time: string, on = table): string {
  const ms = toMs(date), minutes = at(time), h = headline(on, whatsNext(on, ms, minutes, QUIET), ms, minutes, instant(ms, minutes));
  const until = typeof h.until === "string" ? h.until : "in " + h.until.flat().join(" ");
  return [h.what, until, h.detail].filter(Boolean).join(" | ");
}

interface Step {
  what: string;
  kind: string;
  target: number;
  /** The instant this stops being what comes next. */
  until: number;
}

/**
 * The mosque's rule written out a second time, on real instants instead of clock times:
 * every salah counts down to its jamaat, only Maghrib to its athan first, and
 * Jumu’ah stands in for Dhuhr on Fridays.
 */
function byTheRule(days: DayRow[]): Step[] {
  return days.flatMap((row) => {
    const ms = toMs(row.date), start = (minutes: number | null): number => instant(ms, minutes!);
    const jamaat = (what: string, target: number): Step[] => [
      { what, kind: "jamaat", target, until: target },
      { what, kind: "now", target, until: target + QUIET * 6e4 },
    ];
    const athan = start(row.maghrib);
    return [
      ...jamaat("Fajr Jama’ah", start(row.fajr_jamaat)),
      ...(isFriday(ms) ? jamaat("Jumu’ah", start(row.jumuah)) : jamaat("Dhuhr Jama’ah", start(row.dhuhr_jamaat))),
      ...jamaat("Asr Jama’ah", start(row.asr_jamaat)),
      { what: "Maghrib Athan", kind: "athan", target: athan, until: athan },
      ...jamaat("Maghrib Jama’ah", start(row.maghrib_jamaat)),
      ...jamaat("Isha Jama’ah", start(row.isha_jamaat)),
    ];
  });
}

const minutesOf = (until: Wait | string): number | string =>
  typeof until === "string" ? until : until.reduce((sum, [n, unit]) => sum + Number(n) * ({ h: 60, min: 1, s: 1 / 60 }[unit] ?? NaN), 0);

describe("the countdown, minute by minute through a whole day", () => {
  const late = changed("2027-06-21", { isha: 1450, isha_jamaat: 1465 });
  test.each<[string, string, DayRow[]]>([
    ["the first day", "2026-12-22", rows],
    ["a Friday", "2026-12-25", rows],
    ["New Year’s Day", "2027-01-01", rows],
    ["the day the clocks go forward", "2027-03-28", rows],
    ["the longest day", "2027-06-21", rows],
    ["the evening of an Isha after midnight", "2027-06-21", late],
    ["the small hours after it", "2027-06-22", late],
    ["the day the clocks go back", "2027-10-31", rows],
    ["the last day, a Friday", "2027-12-31", rows],
  ])("%s", (_, date, days) => {
    const on = timetable(days), ms = toMs(date), steps = byTheRule(days.filter((r) => Math.abs(toMs(r.date) - ms) <= DAY_MS));
    let minutes = 0;
    for (let now = instant(ms, 0); now < instant(ms + DAY_MS, 0); now += 6e4, minutes++) {
      const clock = ukClock(now), rule = steps.find((step) => now < step.until), next = whatsNext(on, clock.day, clock.minutes, QUIET);
      const where = `${date} ${Math.floor(clock.minutes / 60)}:${clock.minutes % 60}`;
      expect(clock.day, where).toBe(ms);
      expect(next && { kind: next.kind, target: instant(next.day.ms, next.at) }, where).toEqual(rule ? { kind: rule.kind, target: rule.target } : null);
      const line = headline(on, next, clock.day, clock.minutes, now);
      if (!rule) {
        expect(line, where).toEqual({ what: "Prayer times", until: "", detail: "The timetable ends on 31 December 2027." });
        continue;
      }
      expect(line.what, where).toBe(rule.what);
      if (rule.kind === "now") expect(line.until, where).toBe("is now");
      else expect(minutesOf(line.until), where).toBeCloseTo((rule.target - now) / 6e4, 6);
    }
    expect(minutes).toBe({ "2027-03-28": 23 * 60, "2027-10-31": 25 * 60 }[date] ?? 1440);
  });
});

describe("the words", () => {
  test("a weekday from start to end", () => {
    expect(says("2026-12-22", "06:00")).toBe("Fajr Jama’ah | in 1 h 0 min 00 s | Begins 6:46 am, Jama’ah 7:00 am");
    expect(says("2026-12-22", "06:46")).toBe("Fajr Jama’ah | in 14 min 00 s | Began 6:46 am, Jama’ah 7:00 am");
    expect(says("2026-12-22", "07:00")).toBe("Fajr Jama’ah | is now | Began 6:46 am, Jama’ah 7:00 am");
    expect(says("2026-12-22", "07:09")).toBe("Fajr Jama’ah | is now | Began 6:46 am, Jama’ah 7:00 am");
    expect(says("2026-12-22", "07:10")).toBe("Dhuhr Jama’ah | in 5 h 35 min 00 s | Begins 12:10 pm, Jama’ah 12:45 pm");
    expect(says("2026-12-22", "13:27")).toBe("Asr Jama’ah | in 1 h 3 min 00 s | Began 1:27 pm, Jama’ah 2:30 pm");
    expect(says("2026-12-22", "14:40")).toBe("Maghrib Athan | in 1 h 1 min 00 s | Begins 3:41 pm, Jama’ah 3:46 pm");
    expect(says("2026-12-22", "15:41")).toBe("Maghrib Jama’ah | in 5 min 00 s | Began 3:41 pm, Jama’ah 3:46 pm");
    expect(says("2026-12-22", "15:56")).toBe("Isha Jama’ah | in 3 h 49 min 00 s | Begins 5:22 pm, Jama’ah 7:45 pm");
    expect(says("2026-12-22", "19:55")).toBe("Fajr Jama’ah | in 11 h 5 min 00 s | Begins 6:47 am tomorrow, Jama’ah 7:00 am");
  });

  test("a Friday", () => {
    expect(says("2026-12-25", "11:00")).toBe("Jumu’ah | in 1 h 45 min 00 s | Dhuhr begins 12:11 pm, Jumu’ah 12:45 pm");
    expect(says("2026-12-25", "12:30")).toBe("Jumu’ah | in 15 min 00 s | Dhuhr began 12:11 pm, Jumu’ah 12:45 pm");
    expect(says("2026-12-25", "12:50")).toBe("Jumu’ah | is now | Dhuhr began 12:11 pm, Jumu’ah 12:45 pm");
    expect(says("2026-12-25", "12:55")).toMatch(/^Asr Jama’ah/);
    expect(says("2026-12-25", "12:30", timetable(changed("2026-12-25", { jumuah: null })))).toBe("Dhuhr Jama’ah | in 15 min 00 s | Began 12:11 pm, Jama’ah 12:45 pm");
  });

  test("across the clock changes the wait is real time", () => {
    // By the clock alone these would be 6 h and 7 h.
    expect(says("2027-03-27", "23:45")).toBe("Fajr Jama’ah | in 5 h 0 min 00 s | Begins 5:13 am tomorrow, Jama’ah 5:45 am");
    expect(says("2027-10-30", "23:00")).toBe("Fajr Jama’ah | in 8 h 0 min 00 s | Begins 5:29 am tomorrow, Jama’ah 6:00 am");
  });

  test("a prayer without a jamaat time counts down to its athan and then moves on", () => {
    const on = timetable(changed("2026-12-22", { asr_jamaat: null }));
    expect(says("2026-12-22", "13:00", on)).toBe("Asr Athan | in 27 min 00 s | Begins 1:27 pm");
    expect(says("2026-12-22", "13:27", on)).toMatch(/^Maghrib Athan/);
  });

  test("an Isha after midnight belongs to the evening before", () => {
    const on = timetable(changed("2027-06-21", { isha: 1450, isha_jamaat: 1465 }));
    expect(says("2027-06-21", "23:50", on)).toBe("Isha Jama’ah | in 35 min 00 s | Begins 12:10 am, Jama’ah 12:25 am");
    expect(says("2027-06-22", "00:15", on)).toBe("Isha Jama’ah | in 10 min 00 s | Began 12:10 am, Jama’ah 12:25 am");
    expect(says("2027-06-22", "00:25", on)).toBe("Isha Jama’ah | is now | Began 12:10 am, Jama’ah 12:25 am");
    expect(says("2027-06-22", "00:35", on)).toMatch(/^Fajr Jama’ah .* Begins 2:\d\d am, /);
  });

  test("an Isha after midnight has not begun until it begins", () => {
    const on = timetable(changed("2027-06-21", { isha: 1450, isha_jamaat: 1465 }));
    expect(says("2027-06-22", "00:05", on)).toBe("Isha Jama’ah | in 20 min 00 s | Begins 12:10 am, Jama’ah 12:25 am");
  });

  test("outside the timetable", () => {
    expect(says("2027-12-31", "19:54")).toMatch(/^Isha Jama’ah \| is now/);
    expect(says("2027-12-31", "19:55")).toBe("Prayer times | The timetable ends on 31 December 2027.");
    expect(says("2028-01-01", "12:00")).toBe("Prayer times | There are no times for 1 January 2028 yet.");
    expect(says("2027-01-14", "19:55", timetable(rows.filter((r) => r.date !== "2027-01-15")))).toBe("Prayer times | There are no times for 15 January 2027 yet.");
    expect(says("2026-12-21", "12:00")).toMatch(/^Fajr Jama’ah \| in 19 h/);
    expect(says("2026-12-22", "12:00", timetable([]))).toBe("Prayer times | The timetable hasn’t been added yet.");
  });

  test("a wait", () => {
    expect([80.0833, 60, 5.5, 0.5, 0].map((m) => wait(m).flat().join(" "))).toEqual(["1 h 20 min 05 s", "1 h 0 min 00 s", "5 min 30 s", "30 s", "0 s"]);
  });

  test("the coming Jumu’ah", () => {
    expect(comingJumuah(table, toMs("2026-12-22"))).toMatchObject({ time: 765, date: "Friday 25 December" });
    expect(comingJumuah(table, toMs("2026-12-25"))).toMatchObject({ time: 765, date: "Today, Friday 25 December" });
    expect(comingJumuah(table, toMs("2027-12-31") + DAY_MS)).toBeNull();
    expect(comingJumuah(timetable(changed("2026-12-25", { jumuah: null })), toMs("2026-12-22"))).toBeNull();
  });

  test("the changes of the coming week, without what only moves with the sun", () => {
    const days = rows.map((r) => (r.date >= "2027-02-08" && r.date <= "2027-03-08" ? { ...r, fajr_jamaat: r.fajr + 20, maghrib_jamaat: r.maghrib + 10 } : r));
    const home = (today: string): string => belowTheSky(timetable(days), [], toMs(today)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    const fajr = (today: string): string[] => changeLines(comingChanges(timetable(days), toMs(today)).filter((c) => c.name === "Fajr"));
    // The time of the first day doesn’t stay, and both places say so.
    expect(fajr("2027-02-06")).toEqual(["From Monday 8 February: Fajr Jama’ah 6:26 am and then changing daily"]);
    expect(home("2027-02-06")).toMatch(/Monday 8 Feb Fajr \d:\d\d 6:26 and then changing daily/);
    expect(fajr("2027-02-15")).toEqual([]);
    // The time of the day after Ramadan does.
    expect(fajr("2027-03-02")).toEqual(["From Tuesday 9 March: Fajr Jama’ah 5:45 am"]);
    expect(home("2027-03-02")).toContain("Tuesday 9 Mar Fajr 5:24 5:45");
    expect(home("2027-03-02")).not.toContain("daily");
  });

  test("a time that starts to move with the sun, also where its first day has the old time or the sun stands still", () => {
    /** From 5 January, with Fajr beginning at these minutes after 6:00 and its Jama’ah 20 minutes later from `start` until `end`. On other days it is at 7:00. */
    const lines = (begins: number[], start: number, today: string, end = 99): string[] => {
      const days = begins.map((m, n) => ({ ...rows[0]!, date: toDate(toMs("2027-01-05") + n * DAY_MS), fajr: 360 + m, fajr_jamaat: n < start || n >= end ? 420 : 380 + m }));
      return changeLines(comingChanges(timetable(days), toMs(today)));
    };
    expect(lines([41, 41, 40, 39, 38, 37, 36], 2, "2027-01-05")).toEqual(["From Friday 8 January: Fajr Jama’ah 6:59 am and then changing daily"]);
    expect(lines([41, 41, 40, 39, 38, 37, 36], 2, "2027-01-08")).toEqual([]);
    expect(lines([48, 48, 48, 48, 49, 49, 50], 2, "2027-01-05")).toEqual(["From Thursday 7 January: Fajr Jama’ah 7:08 am and then changing daily"]);
    // The same when it stops, on a day on which the old time is as much later as the beginning of Fajr.
    expect(lines([32, 34, 36, 38, 40, 42, 44], 0, "2027-01-05", 4)).toEqual(["From Saturday 9 January: Fajr Jama’ah 7:00 am"]);
  });

  test("no time that stays is said to change daily", () => {
    const said = rows.flatMap((r) => comingChanges(table, toMs(r.date))).filter((c) => c.movesOn && c.ms !== toMs("2027-02-08"));
    expect(said).toEqual([]);
  });

  test("the Hijri date", () => {
    expect(hijriText(toMs("2026-12-22"), 0)).toBe("13 Rajab 1448");
    expect(hijriText(toMs("2026-12-22"), -1)).toBe("12 Rajab 1448");
  });
});

describe("a day of the timetable", () => {
  test("a Friday shows Jumu’ah in place of Dhuhr", () => {
    const friday = table.day(toMs("2026-12-25")), thursday = table.day(toMs("2026-12-24"));
    expect(friday).toMatchObject({ known: true, friday: true, names: ["Fajr", "Sunrise", "Jumu’ah", "Asr", "Maghrib", "Isha"], begins: [408, 508, 731, 809, 943, 1044], jamaat: [420, null, 765, 870, 948, 1185] });
    expect(thursday.names[2]).toBe("Dhuhr");
  });

  test("a day it doesn’t have still has a sky", () => {
    const day = table.day(toMs("2030-06-21"));
    expect(day.known).toBe(false);
    expect(day.begins.every((t) => t === null)).toBe(true);
    expect(day.at).toEqual([...day.at].sort((a, b) => a - b));
  });

  test("its first and last days", () => {
    expect([table.first, table.last]).toEqual([toMs("2026-12-22"), toMs("2027-12-31")]);
    expect(timetable([]).empty).toBe(true);
  });

  test("the last day visitors can turn to", () => {
    const end = (today: string): string => toDate(table.end(toMs(today)));
    expect(["2026-01-01", "2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01", "2027-12-31"].map(end)).toEqual(["2026-12-31", "2026-12-31", "2027-12-31", "2027-12-31", "2027-12-31", "2027-12-31"]);
    expect(timetable([]).end(toMs("2027-01-01"))).toBeNaN();
  });
});
