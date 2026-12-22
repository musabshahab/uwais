import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { plan } from "../../src/shared/check.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { FIELDS, type DayPatch, type DayRow, type Field } from "../../src/shared/times.ts";

const { patches } = mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) })));
const seed = plan(new Map(), patches);
const days = new Map(seed.rows.map((r) => [r.date, r]));
const TUESDAY = "2026-12-22", THURSDAY = "2026-12-24", FRIDAY = "2026-12-25";

/** The problems of one changed day of the timetable, as "error isha: text". */
const problems = (date: string, change: Partial<Record<Field, number>>, existing: Map<string, DayRow> = days): string[] =>
  plan(existing, [{ date, ...change }]).problems.map((p) => {
    expect(p.date).toBe(date);
    return `${p.level} ${p.field}: ${p.text}`;
  });

const without = (date: string, field: Field): Map<string, DayRow> => new Map([...days].map(([d, r]) => [d, d === date ? { ...r, [field]: null } : r]));

test("the mosque’s timetable has no problems at all", () => {
  expect(seed.problems).toEqual([]);
  expect(seed.rows).toHaveLength(375);
  expect([seed.added.length, seed.changed, seed.same]).toEqual([375, [], []]);
});

describe("what would change", () => {
  test("nothing, the second time", () => {
    const again = plan(days, patches);
    expect([again.rows, again.added, again.changed, again.problems]).toEqual([[], [], [], []]);
    expect(again.same).toHaveLength(375);
  });

  test("only the times that are given", () => {
    const { rows, changed, same } = plan(days, [{ date: THURSDAY, isha_jamaat: 1200 }, { date: TUESDAY, isha_jamaat: 1185 }]);
    expect(rows).toEqual([{ ...days.get(THURSDAY)!, isha_jamaat: 1200 }]);
    expect([changed, same]).toEqual([[THURSDAY], [TUESDAY]]);
  });

  test("two patches for one day add up, and days come out in order", () => {
    const { rows, changed } = plan(days, [{ date: THURSDAY, fajr_jamaat: 425 }, { date: TUESDAY, fajr_jamaat: 425 }, { date: THURSDAY, asr_jamaat: 875 }]);
    expect(changed).toEqual([TUESDAY, THURSDAY]);
    expect(rows.map((r) => [r.date, r.fajr_jamaat, r.asr_jamaat])).toEqual([[TUESDAY, 425, 870], [THURSDAY, 425, 875]]);
  });

  test("a new day without jamaats is allowed, with a warning for each, and has every field", () => {
    const { rows, added, problems: found } = plan(new Map(), [{ date: TUESDAY, fajr: 406, sunrise: 506, dhuhr: 730, asr: 807, maghrib: 941, isha: 1042 }]);
    expect(Object.keys(rows[0]!)).toEqual(["date", ...FIELDS]);
    expect(rows[0]!.isha_jamaat).toBeNull();
    expect(added).toEqual([TUESDAY]);
    expect(found.map((p) => [p.level, p.text])).toEqual(["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"].map((name) => ["warning", `${name} Jama’ah has no time`]));
  });

  test("a day that is saved already isn’t asked for the jamaats it never had", () => {
    expect(problems(TUESDAY, { fajr_jamaat: 425 }, without(TUESDAY, "asr_jamaat"))).toEqual([]);
  });

  test("a new Friday with Jumu’ah needs no Dhuhr jamaat", () => {
    const { dhuhr_jamaat: _, ...friday } = days.get(FRIDAY)!;
    expect(plan(new Map(), [friday as DayPatch]).problems).toEqual([]);
  });
});

describe("errors", () => {
  test("a new day needs all its beginning times", () => {
    const { rows, added, problems: found } = plan(days, [{ date: "2028-01-01", fajr: 409, isha: 1049 } satisfies DayPatch]);
    expect([rows, added]).toEqual([[], []]);
    expect(found.map((p) => [p.level, p.field, p.text])).toEqual([
      ["error", "sunrise", "Sunrise has no beginning time"], ["error", "dhuhr", "Dhuhr has no beginning time"],
      ["error", "asr", "Asr has no beginning time"], ["error", "maghrib", "Maghrib has no beginning time"],
    ]);
  });

  test("a day that isn’t in the calendar", () => {
    const { date: _, ...times } = days.get(TUESDAY)!;
    expect(problems("2027-02-30", times as Record<Field, number>)).toEqual(["error fajr: This is not a real date"]);
  });

  test("something that isn’t a time of day", () => {
    expect(problems(TUESDAY, { isha_jamaat: 1680 })).toEqual(["error isha_jamaat: Isha Jama’ah is not a time of day"]);
    expect(problems(TUESDAY, { asr_jamaat: 870.5 })).toEqual(["error asr_jamaat: Asr Jama’ah is not a time of day"]);
    expect(problems(TUESDAY, { fajr: -1 })).toEqual(["error fajr: Fajr is not a time of day"]);
  });

  test("beginnings out of order", () => {
    expect(problems(TUESDAY, { asr: 87 })).toEqual(["error asr: Asr is not after Dhuhr"]);
    expect(problems(TUESDAY, { sunrise: 406 })).toEqual(["error sunrise: Sunrise is not after Fajr"]);
    expect(problems(TUESDAY, { isha: 10 })).toEqual(["error isha: Isha is not after Maghrib"]);
  });
});

describe("warnings", () => {
  test.each<[string, Partial<Record<Field, number>>, string]>([
    ["a Fajr jamaat too early", { fajr_jamaat: 405 }, "fajr_jamaat: Fajr Jama’ah is before Fajr begins"],
    ["a Fajr jamaat at sunrise", { fajr_jamaat: 506 }, "fajr_jamaat: Fajr Jama’ah is not before sunrise"],
    ["a Dhuhr jamaat in the morning", { dhuhr_jamaat: 45 }, "dhuhr_jamaat: Dhuhr Jama’ah is before Dhuhr begins"],
    ["a Dhuhr jamaat in the time of Asr", { dhuhr_jamaat: 807 }, "dhuhr_jamaat: Dhuhr Jama’ah is not before Asr begins"],
    ["an Asr jamaat at 2:30 in the night", { asr_jamaat: 150 }, "asr_jamaat: Asr Jama’ah is before Asr begins"],
    ["a Maghrib jamaat in the time of Isha", { maghrib_jamaat: 1042 }, "maghrib_jamaat: Maghrib Jama’ah is not before Isha begins"],
    ["an Isha jamaat before Isha", { isha_jamaat: 1041 }, "isha_jamaat: Isha Jama’ah is before Isha begins"],
    ["an Isha jamaat in the small hours", { isha_jamaat: 1441 }, "isha_jamaat: Isha Jama’ah is more than 3 hours after Isha begins"],
    ["Jumu’ah on a Tuesday", { jumuah: 765 }, "jumuah: There is a Jumu’ah time on a day that isn’t Friday. It won’t be shown"],
  ])("%s", (_, change, text) => {
    expect(problems(TUESDAY, change)).toEqual([`warning ${text}`]);
  });

  test("a jamaat at the very minute its time begins is fine", () => {
    expect(problems(TUESDAY, { fajr_jamaat: 406, maghrib_jamaat: 941 })).toEqual([]);
  });

  test("Fridays", () => {
    expect(problems(FRIDAY, { jumuah: 700 })).toEqual(["warning jumuah: Jumu’ah is before Dhuhr begins"]);
    expect(problems(FRIDAY, { asr_jamaat: 875 }, without(FRIDAY, "jumuah"))).toEqual(["warning jumuah: This Friday has no Jumu’ah time"]);
    // Dhuhr's jamaat is only shown on a Friday when there is no Jumu’ah.
    expect(problems(FRIDAY, { dhuhr_jamaat: 45 })).toEqual([]);
    expect(problems(FRIDAY, { dhuhr_jamaat: 45 }, without(FRIDAY, "jumuah"))).toHaveLength(2);
  });

  test("a beginning that jumps from one day to the next", () => {
    expect(problems(THURSDAY, { fajr: 422, fajr_jamaat: 430 })).toEqual([]);
    expect(problems(THURSDAY, { fajr: 423, fajr_jamaat: 430 })).toEqual(["warning fajr: Fajr jumps by more than 15 minutes from the day before"]);
    // The first day has nothing before it to jump from, but it has a day after.
    expect(problems(TUESDAY, { fajr: 360 })).toEqual(["warning fajr: Fajr jumps by more than 15 minutes to the day after"]);
  });

  test("an Isha that crosses midnight doesn’t jump", () => {
    const summer = new Map([["2027-06-20", { ...days.get("2027-06-20")!, isha: 1438 }]]);
    const { date, ...times } = days.get("2027-06-21")!;
    expect(problems(date, { ...(times as Record<Field, number>), isha: 1441, isha_jamaat: 1450 }, summer)).toEqual([]);
  });

  test.each([["2027-03-28", -60], ["2027-10-31", 60]])("the clocks change on %s", (date, wrong) => {
    const row = days.get(date)!;
    expect(problems(date, { isha_jamaat: row.isha_jamaat! + 1 })).toEqual([]);
    expect(problems(date, { maghrib: row.maghrib + wrong, maghrib_jamaat: row.maghrib + wrong + 5 })).toEqual([
      "warning maghrib: Maghrib doesn’t move by an hour on the day the clocks change",
    ]);
  });
});
