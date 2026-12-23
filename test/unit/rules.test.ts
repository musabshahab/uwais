import { describe, expect, test } from "vitest";
import csv from "../../seed/2027.csv?raw";
import { yearCsv } from "../../scripts/make-year.ts";
import { clockChange, makeYear } from "../../scripts/timetable-rules.ts";
import { plan } from "../../src/shared/check.ts";
import { hijri } from "../../src/shared/hijri.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { addDays, isFriday, toDate, toMs, type DayRow, type Field } from "../../src/shared/times.ts";

const seed = plan(new Map(), mergeSheets([readSheet({ name: "Seed", rows: readCsv(csv) })]).patches).rows;
const from = new Map(seed.map((r) => [r.date, r]));
const isRamadan = (date: string): boolean => hijri(toMs(date)).month === "Ramadan";

test("the rules give the mosque’s own 2027 back", () => {
  expect(makeYear(2027, from)).toEqual(seed);
});

test("the clocks change on the last Sundays of March and October", () => {
  expect([2027, 2028, 2030].flatMap((year) => [clockChange(year, "03"), clockChange(year, "10")].map(toDate)))
    .toEqual(["2027-03-28", "2027-10-31", "2028-03-26", "2028-10-29", "2030-03-31", "2030-10-27"]);
});

test("a year in which a Jama’ah doesn’t fit is not made", () => {
  const late = new Map(seed.map((r) => [r.date, r.date.slice(5, 7) === "04" ? { ...r, asr: 18 * 60 + 30 } : r]));
  expect(() => makeYear(2028, late)).toThrow("Asr Jama’ah doesn’t fit");
});

test("the file has every day and time of the year, Jumu’ah too", () => {
  const rows = makeYear(2028, from), { patches, conflicts } = mergeSheets([readSheet({ name: "2028", rows: readCsv(yearCsv(rows)) })]);
  expect(conflicts).toEqual([]);
  expect(plan(new Map(), patches)).toMatchObject({ rows, problems: [] });
  expect(yearCsv(seed)).toBe(csv);
});

test("29 February is halfway between its neighbours", () => {
  const [before, leap, after] = ["2028-02-28", "2028-02-29", "2028-03-01"].map((date) => makeYear(2028, from).find((r) => r.date === date)!);
  expect(leap).toMatchObject({ fajr: 323, sunrise: 417, maghrib: 1062 });
  expect([before!.sunrise, after!.sunrise]).toEqual([419, 414]);
});

// 2028 has a 29 February, Ramadan comes twice in 2030, and every weekday is a 1 January at least once.
describe.each(Array.from({ length: 13 }, (_, n) => 2027 + n))("%i", (year) => {
  const rows = makeYear(year, from), spring = toDate(clockChange(year, "03")), autumn = toDate(clockChange(year, "10"));
  const by = new Map(rows.map((r) => [r.date, r])), plain = rows.filter((r) => !isRamadan(r.date));
  const failing = (days: DayRow[], ok: (r: DayRow) => boolean): string[] => days.filter((r) => !ok(r)).map((r) => r.date);
  /** The days on which a time is not what it was the day before. */
  const moves = (f: Field): string[] => rows.slice(1).filter((r) => by.get(addDays(r.date, -1))![f] !== r[f]).map((r) => r.date);

  test("has every day once, with an hour more between the clock changes", () => {
    expect(rows.map((r) => r.date)).toEqual(Array.from({ length: new Date(Date.UTC(year, 1, 29)).getUTCDate() === 29 ? 366 : 365 }, (_, n) => addDays(`${year}-01-01`, n)));
    for (const day of [spring, autumn]) {
      const jump = by.get(day)!.sunrise - by.get(addDays(day, -1))!.sunrise;
      expect(Math.abs(jump - (day === spring ? 60 : -60)), day).toBeLessThan(5);
    }
  });

  test("changes times only on Fridays, when the clocks change and around Ramadan", () => {
    const allowed = (date: string): boolean => isFriday(toMs(date)) || date === spring || date === autumn;
    expect([...moves("asr_jamaat"), ...moves("isha_jamaat")].filter((d) => !allowed(d))).toEqual([]);
    expect(moves("dhuhr_jamaat")).toEqual([spring, autumn]);
    expect(moves("fajr_jamaat").filter((d) => !allowed(d) && !isRamadan(d) && !isRamadan(addDays(d, -1)))).toEqual([]);
  });

  test("keeps the rules every day", () => {
    expect(failing(plain, (r) => r.maghrib_jamaat === r.maghrib + 5)).toEqual([]);
    expect(failing(rows.filter((r) => isRamadan(r.date)), (r) => r.fajr_jamaat === r.fajr + 20 && r.maghrib_jamaat === r.maghrib + 10)).toEqual([]);
    expect(failing(plain, (r) => r.fajr_jamaat! >= 180 && r.fajr_jamaat! <= 420 && r.fajr_jamaat! % 15 === 0 && r.sunrise - r.fajr_jamaat! >= 45)).toEqual([]);
    expect(failing(rows, (r) => r.isha_jamaat! >= 1185 && r.isha_jamaat! >= r.isha + 5 && r.isha_jamaat! % 15 === 0)).toEqual([]);
    // Never 5:00, and nothing between 3:00 and 4:00.
    expect(failing(rows, (r) => r.asr_jamaat! >= 870 && r.asr_jamaat! <= 1140 && r.asr_jamaat !== 1020 && !(r.asr_jamaat! > 900 && r.asr_jamaat! < 960))).toEqual([]);
    expect(failing(rows.filter((r) => r.asr_jamaat === 960), (r) => r.maghrib > 1020)).toEqual([]);
    // And it moves there as soon as that holds for a whole week.
    const four = rows.findIndex((r) => r.asr_jamaat === 960), week = rows.slice(four - 7, four);
    expect(Math.min(...week.map((r) => r.maghrib)), rows[four]!.date).toBeLessThanOrEqual(1020);
    expect(failing(rows, (r) => r.jumuah === (isFriday(toMs(r.date)) ? r.dhuhr_jamaat : null))).toEqual([]);
  });

  test("brings Fajr back from 3:00 by a quarter of an hour every Friday, until it is as late as sunrise allows", () => {
    // From the last day at 3:00 to the end of August, before the hold at 6:00.
    const back = rows.slice(rows.findLastIndex((r) => r.fajr_jamaat === 180) + 1).filter((r) => r.date < `${year}-09-01`);
    const steps = back.map((r) => [r.date, r.fajr_jamaat! - by.get(addDays(r.date, -1))!.fajr_jamaat!] as const).filter(([, step]) => step);
    expect(steps.slice(0, 2).map(([, step]) => step)).toEqual([15, 15]);
    expect(steps.filter(([date, step]) => step !== 15 || !isFriday(toMs(date)))).toEqual([]);
    // No more than two quarters before it could be: a week holds one, and its first or last day decides.
    expect(failing(back.filter((r) => r.date > `${year}-07-25`), (r) => r.sunrise - r.fajr_jamaat! < 75)).toEqual([]);
  });

  test("moves Asr a full hour with the clocks in March, and then a quarter of an hour every Friday up to 7:00", () => {
    const steps = moves("asr_jamaat").filter((d) => d >= spring && d < `${year}-08-01`).map((d) => by.get(d)!.asr_jamaat);
    expect([by.get(addDays(spring, -1))!.asr_jamaat, ...steps]).toEqual([1005, 1065, 1080, 1095, 1110, 1125, 1140]);
  });

  test("reaches every limit", () => {
    const span = (f: Field, days = rows): number[] => [Math.min(...days.map((r) => r[f]!)), Math.max(...days.map((r) => r[f]!))];
    expect(span("fajr_jamaat", plain)).toEqual([180, 420]);
    expect(span("asr_jamaat")).toEqual([870, 1140]);
    expect(span("isha_jamaat")).toEqual([1185, 1380]);
  });
});
