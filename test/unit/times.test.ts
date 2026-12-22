import { describe, expect, test } from "vitest";
import {
  DAY_MS, FIELDS, addDays, instant, isFriday, isRealDate, longDate, pack, time12, time24, toDate, toMs, ukClock, ukOffset, unpack, type DayRow,
} from "../../src/shared/times.ts";

const SPRING = toMs("2027-03-28"), AUTUMN = toMs("2027-10-31");
const iso = (epoch: number): string => new Date(epoch).toISOString().slice(0, 16) + "Z";

test("a day survives the trip over the wire", () => {
  const row = { date: "2026-12-22", ...Object.fromEntries(FIELDS.map((f, i) => [f, f === "jumuah" ? null : 400 + i])) } as DayRow;
  expect(pack(row)).toEqual(["2026-12-22", 400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, null]);
  expect(unpack(pack(row))).toEqual(row);
  expect(unpack(["2026-12-22", 400]).isha).toBeNull();
});

describe("dates", () => {
  test("to and from milliseconds, and counting days", () => {
    expect(toMs("2026-12-22")).toBe(Date.UTC(2026, 11, 22));
    expect(toDate(Date.UTC(2026, 11, 22, 23, 59))).toBe("2026-12-22");
    expect([addDays("2026-12-31", 1), addDays("2028-03-01", -1), addDays("2027-03-28", 1)]).toEqual(["2027-01-01", "2028-02-29", "2027-03-29"]);
    expect([isFriday(toMs("2026-12-25")), isFriday(toMs("2026-12-26"))]).toEqual([true, false]);
    expect(longDate(toMs("2026-12-25"))).toBe("Friday 25 December");
  });

  test("real ones only", () => {
    expect(["2026-12-22", "2028-02-29"].every(isRealDate)).toBe(true);
    expect(["2027-02-29", "2026-13-01", "2026-12-32", "22/12/2026", "2026-1-1", "", "2026-12-22T00:00"].some(isRealDate)).toBe(false);
  });
});

describe("the UK clock", () => {
  test("winter and summer", () => {
    expect(ukClock(Date.UTC(2026, 11, 22, 6, 46, 30))).toEqual({ day: toMs("2026-12-22"), minutes: 406.5 });
    expect(ukClock(Date.UTC(2027, 5, 21, 23, 30))).toEqual({ day: toMs("2027-06-22"), minutes: 30 });
    expect(ukClock(toMs("2027-01-01"))).toEqual({ day: toMs("2027-01-01"), minutes: 0 });
    expect([ukOffset(toMs("2026-12-22")), ukOffset(toMs("2027-06-21"))]).toEqual([0, 60]);
  });

  test("the clocks go forward at 1:00 on 28 March 2027 and back at 2:00 on 31 October", () => {
    const spring = SPRING + 60 * 6e4, autumn = AUTUMN + 60 * 6e4;
    expect([ukOffset(spring - 1000), ukOffset(spring)]).toEqual([0, 60]);
    expect([ukClock(spring - 6e4).minutes, ukClock(spring).minutes]).toEqual([59, 120]);
    expect([ukOffset(autumn - 1000), ukOffset(autumn)]).toEqual([60, 0]);
    expect([ukClock(autumn - 6e4).minutes, ukClock(autumn).minutes]).toEqual([119, 60]);
  });

  test("the instant a clock time stands for", () => {
    expect(iso(instant(toMs("2026-12-22"), 406))).toBe("2026-12-22T06:46Z");
    expect(iso(instant(toMs("2027-06-21"), 180))).toBe("2027-06-21T02:00Z");
    expect(iso(instant(toMs("2027-06-21"), 1450))).toBe("2027-06-21T23:10Z");
    expect(iso(instant(SPRING, 0))).toBe("2027-03-28T00:00Z");
    expect(iso(instant(SPRING, 345))).toBe("2027-03-28T04:45Z");
    expect(iso(instant(AUTUMN, 0))).toBe("2027-10-30T23:00Z");
    expect(iso(instant(AUTUMN, 375))).toBe("2027-10-31T06:15Z");
    // An Isha after midnight on the night the clocks change still counts on the evening's date.
    expect(iso(instant(SPRING - DAY_MS, 1445))).toBe("2027-03-28T00:05Z");
    expect(iso(instant(AUTUMN - DAY_MS, 1445))).toBe("2027-10-30T23:05Z");
  });

  test("a clock time and its instant agree through every hour of the year", () => {
    for (let ms = toMs("2027-01-01"); ms < toMs("2028-01-01"); ms += DAY_MS) {
      for (let h = 0; h < 24; h++) {
        // This hour doesn't exist on the day the clocks go forward.
        if (ms === SPRING && h === 1) continue;
        const clock = ukClock(instant(ms, h * 60));
        if (clock.day !== ms || clock.minutes !== h * 60) expect.fail(`${toDate(ms)} ${h}:00 became ${toDate(clock.day)} ${clock.minutes / 60}`);
      }
    }
  });
});

describe("writing times", () => {
  test("on a 12-hour clock", () => {
    expect([0, 5, 346, 719, 720, 807, 1439, 1450].map((m) => time12(m))).toEqual(["12:00", "12:05", "5:46", "11:59", "12:00", "1:27", "11:59", "12:10"]);
    expect([0, 346, 720, 807, 1450].map((m) => time12(m, true))).toEqual(["12:00 am", "5:46 am", "12:00 pm", "1:27 pm", "12:10 am"]);
  });

  test("on a 24-hour clock", () => {
    expect([0, 346, 807, 1439, 1440, 1450, 346.9, -1].map(time24)).toEqual(["00:00", "05:46", "13:27", "23:59", "00:00", "00:10", "05:46", "23:59"]);
  });
});
