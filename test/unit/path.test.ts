import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { plan } from "../../src/shared/check.ts";
import { Timetable } from "../../src/shared/day.ts";
import { onPath, Warp } from "../../src/shared/path.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { DAY_MS, pack, toMs, type DayRow } from "../../src/shared/times.ts";

const rows = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches).rows;
const timetable = (days: DayRow[]): Timetable => new Timetable({ days: days.map(pack) });
const table = timetable(rows);
const changed = (date: string, change: Partial<DayRow>): Timetable => timetable(rows.map((r) => (r.date === date ? { ...r, ...change } : r)));

describe("when the sun is on its path", () => {
  test("on every date, from before Fajr until exactly an hour after Isha’s jamaat", () => {
    expect(rows).toHaveLength(375);
    for (const row of rows) {
      const ms = toMs(row.date), last = row.isha_jamaat! + 60;
      // One expect for a whole day: one for every minute takes seconds.
      const wrong: number[] = [];
      for (let m = row.fajr - 100; m <= Math.min(last, 1439); m++) if (onPath(table, ms, m) !== m) wrong.push(m);
      for (let m = last + 0.02; m < 1440; m++) if (onPath(table, ms, m) !== null) wrong.push(m);
      expect(wrong, `minutes of ${row.date}`).toEqual([]);
      expect(onPath(table, ms, row.fajr - 101), row.date).toBeNull();
    }
  });

  test("when Isha’s jamaat is at 11 pm the hour ends at midnight, and the new day starts without a sun", () => {
    const ms = toMs("2027-06-21");
    expect(onPath(table, ms, 1439.99)).toBe(1439.99);
    for (const m of [0, 0.01, 1, 43]) expect(onPath(table, ms + DAY_MS, m)).toBeNull();
    expect(onPath(table, ms + DAY_MS, 45)).toBe(45);
  });

  test("a later jamaat finishes its hour after midnight, at the end of the path and not at its start", () => {
    const late = changed("2027-06-21", { isha_jamaat: 23 * 60 + 30 }), next = toMs("2027-06-22");
    expect(onPath(late, next, 0)).toBe(1440);
    expect(onPath(late, next, 29.9)).toBeCloseTo(1469.9, 6);
    expect(onPath(late, next, 30)).toBeNull();
  });

  test("without a jamaat for Isha the sun still stays a while after Isha begins", () => {
    const none = changed("2027-01-14", { isha_jamaat: null }), { isha } = rows.find((r) => r.date === "2027-01-14")!;
    expect(onPath(none, toMs("2027-01-14"), isha + 100)).toBe(isha + 100);
    expect(onPath(none, toMs("2027-01-14"), isha + 101)).toBeNull();
  });
});

describe("where the sun is on its path", () => {
  // A small phone and a TV: their columns, the width of the page, and the room the sun needs at the side.
  const screens = [[[36, 86, 135, 185, 234, 284], 320, 18], [[425, 685, 945, 1205, 1460, 1720], 1920, 28]] as const;

  test("on every date it moves forward without stopping, and all of it shows, from the first minute to the last", () => {
    for (const [cx, width, margin] of screens) {
      for (const row of rows) {
        const warp = new Warp(table.day(toMs(row.date)), [...cx], width, margin);
        const wrong: number[] = [];
        let before = margin - 1;
        for (let m = row.fajr - 100; m <= row.isha_jamaat! + 60; m++) {
          const x = warp.x(m);
          if (!(x > before)) wrong.push(m);
          before = x;
        }
        expect(wrong, `minutes of ${row.date}`).toEqual([]);
        expect(before, row.date).toBeCloseTo(width - margin, 6);
        // It has not reached the end when Isha's jamaat starts, which is what went wrong before.
        expect(warp.x(row.isha_jamaat!), row.date).toBeLessThan(width - margin - 1);
      }
    }
  });

  test("it stands over each salah’s column when that salah begins, and a place turns back into its time", () => {
    const [cx, width, margin] = screens[0], day = table.day(toMs("2026-12-22")), warp = new Warp(day, [...cx], width, margin);
    expect(day.at.map((m) => Math.round(warp.x(m)))).toEqual(cx);
    for (const m of [350, 406, 730, 943, 1122, 1185, 1240]) expect(warp.minutes(warp.x(m))).toBeCloseTo(m, 2);
    expect(warp.minutes(width)).toBeCloseTo(1245, 3);
    expect(onPath(table, day.ms, warp.minutes(width))).not.toBeNull();
  });
});
