import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { plan } from "../../src/shared/check.ts";
import { Timetable } from "../../src/shared/day.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { colourAt, gradient, hex, landAt, luminance, mix, rgb, skyAt } from "../../src/shared/sky.ts";
import { sunOf, sunTimes } from "../../src/shared/sun.ts";
import { pack, toMs } from "../../src/shared/times.ts";

const { rows } = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches);
const table = new Timetable({ days: rows.map(pack) });
const days = rows.map((r) => table.day(toMs(r.date)));
/** The sun's middle is this far below the horizon when its edge touches it. */
const HORIZON = -0.833;

describe("the sun, on every day of the timetable", () => {
  test("touches the horizon at that day’s sunrise and Maghrib", () => {
    for (const day of days) {
      const sun = sunOf(day);
      expect(sun.height(day.begins[1]!)).toBeCloseTo(HORIZON, 6);
      expect(sun.height(day.begins[4]!)).toBeCloseTo(HORIZON, 6);
      expect(sun.light).toBe(day.begins[4]! - day.begins[1]!);
    }
  });

  test("always has a height, highest at noon, up only between those two times", () => {
    for (const day of days) {
      const sun = sunOf(day), top = sun.height(sun.noon);
      for (let m = 0; m < 1440; m += 15) {
        const height = sun.height(m), where = `${day.ms} ${m}`;
        expect(Number.isFinite(height), where).toBe(true);
        expect(height, where).toBeLessThanOrEqual(top + 1e-9);
        expect(height > HORIZON + 1e-6, where).toBe(m > day.begins[1]! && m < day.begins[4]!);
      }
    }
  });
});

test("a day without times gets a likely sun, close to the mosque’s own times", () => {
  for (const day of days) {
    const offset = day.ms >= toMs("2027-03-28") && day.ms < toMs("2027-10-31") ? 60 : 0;
    const guess = sunTimes(day.ms, offset);
    expect(guess).toEqual([...guess].sort((a, b) => a - b));
    for (const i of [1, 4]) expect(Math.abs(guess[i]! - day.begins[i]!)).toBeLessThanOrEqual(5);
  }
});

describe("the sky", () => {
  test("has five real colours at every hour of every day", () => {
    for (const day of days) {
      for (let m = 0; m < 1440; m += 60) {
        const stops = skyAt(day, m);
        expect(stops).toHaveLength(5);
        expect(stops.flat().every((v) => v >= 0 && v <= 255)).toBe(true);
      }
    }
  });

  test("moves smoothly from minute to minute", () => {
    const day = table.day(toMs("2027-06-21"));
    for (let m = 1; m < 1440; m++) {
      const step = Math.max(...skyAt(day, m).flat().map((v, i) => Math.abs(v - skyAt(day, m - 1).flat()[i]!)));
      expect(step, `${m}`).toBeLessThan(8);
    }
  });

  test("has no seam at midnight, on any night of the year", () => {
    for (let i = 1; i < days.length; i++) {
      // The clocks change at 1 am, so the sun moves by an hour between those two days.
      if (days[i]!.at[1]! - days[i - 1]!.at[1]! > 30 || days[i - 1]!.at[1]! - days[i]!.at[1]! > 30) continue;
      const before = skyAt(days[i - 1]!, 1439).flat(), after = skyAt(days[i]!, 0).flat();
      expect(Math.max(...after.map((v, n) => Math.abs(v - before[n]!))), `${days[i]!.ms}`).toBeLessThan(12);
    }
  });

  test("is dark at midnight and light at noon, and so is the land", () => {
    const day = table.day(toMs("2026-12-22")), sun = sunOf(day);
    expect(luminance(skyAt(day, 0)[4]!)).toBeLessThan(0.1);
    expect(luminance(skyAt(day, sun.noon)[4]!)).toBeGreaterThan(0.5);
    expect(luminance(landAt(sun.height(0), true))).toBeLessThan(0.05);
    expect(luminance(landAt(sun.height(sun.noon), false))).toBeGreaterThan(0.7);
  });

  test("colour sums", () => {
    expect(hex("#0a80ff")).toEqual([10, 128, 255]);
    expect(rgb([10.4, 128, 254.6])).toBe("rgb(10,128,255)");
    expect(mix([0, 0, 0], [100, 200, 50], 0.5)).toEqual([50, 100, 25]);
    expect([luminance([0, 0, 0]), luminance([255, 255, 255])]).toEqual([0, 1]);
    expect(colourAt([[0, [0, 0, 0]], [10, [10, 10, 10]]], 5)).toEqual([5, 5, 5]);
    expect(colourAt([[0, [0, 0, 0]], [10, [10, 10, 10]]], 99)).toEqual([10, 10, 10]);
    expect(gradient([[0, 0, 0], [1, 1, 1], [2, 2, 2], [3, 3, 3], [4, 4, 4]])).toBe("linear-gradient(180deg,rgb(0,0,0) 0.0%,rgb(1,1,1) 40.0%,rgb(2,2,2) 65.0%,rgb(3,3,3) 85.0%,rgb(4,4,4) 100.0%)");
  });
});
