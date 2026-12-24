import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { plan } from "../../src/shared/check.ts";
import { Timetable } from "../../src/shared/day.ts";
import { onArc, sizeOfArc } from "../../src/shared/path.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { pack, toMs } from "../../src/shared/times.ts";

const rows = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches).rows;
const table = new Timetable({ days: rows.map(pack) }), days = rows.map((r) => table.day(toMs(r.date)));
const size = (date: string): number => sizeOfArc(table.day(toMs(date)));

describe("the sun's arc", () => {
  test("starts at sunrise, ends at Maghrib and is highest halfway between them, on every date", () => {
    expect(days).toHaveLength(375);
    for (const day of days) {
      const rise = day.begins[1]!, set = day.begins[4]!;
      expect([rise, (rise + set) / 2, set].map((m) => onArc(day, m))).toEqual([{ across: 0, up: 0 }, { across: 0.5, up: 1 }, { across: 1, up: 0 }]);
    }
  });

  test("goes evenly to the right above the land by day, and back to the left below it by night, without a jump", () => {
    for (const day of days) {
      const rise = day.begins[1]!, set = day.begins[4]!;
      // One expect for a whole day: one for every minute takes seconds.
      const wrong: number[] = [];
      for (let m = 1, last = onArc(day, 0).across; m <= 1440; m++) {
        const { across, up } = onArc(day, m % 1440), step = across - last, light = m > rise && m <= set;
        if (step > 0 !== light || Math.abs(step) > 0.0045 || up > 0 !== (m > rise && m < set)) wrong.push(m);
        last = across;
      }
      expect(wrong, `minutes of ${new Date(day.ms).toDateString()}`).toEqual([]);
    }
  });

  test("is small in winter and big in summer, by how long the sun is out", () => {
    expect(size("2026-12-24")).toBeLessThan(0.01);
    expect(size("2027-06-21")).toBeGreaterThan(0.98);
    expect(size("2027-03-20")).toBeCloseTo(0.49, 1);
    expect(size("2027-09-23")).toBeCloseTo(0.48, 1);
    const steps = days.slice(1).map((day, i) => Math.abs(sizeOfArc(day) - sizeOfArc(days[i]!)));
    expect(Math.max(...steps)).toBeLessThan(0.015);
  });
});
