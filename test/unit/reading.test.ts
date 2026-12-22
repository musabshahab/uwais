import { describe, expect, test } from "vitest";
import { openSheet, outcome, toSend, unanswered, type OpenSheet } from "../../src/client/admin/reading.ts";
import { FIELDS, type DayRow } from "../../src/shared/times.ts";

const MONDAY = "2027-01-04", TUESDAY = "2027-01-05";
const OLD = 1185, NEW = 1200;
const row = (date: string, isha_jamaat = OLD): DayRow => ({
  date, fajr: 408, sunrise: 507, dhuhr: 736, asr: 819, maghrib: 954, isha: 1052,
  fajr_jamaat: 420, dhuhr_jamaat: 765, asr_jamaat: 870, maghrib_jamaat: 959, isha_jamaat, jumuah: null,
});
const saved = (...rows: DayRow[]): Map<string, DayRow> => new Map(rows.map((r) => [r.date, r]));
const uk = (date: string): string => date.split("-").reverse().join("/");

/** Three sheets of one file, each with its own times for the Isha jamaat. */
const sheets = (dates: string[], ...isha: string[][]): OpenSheet[] =>
  isha.map((times, i) => openSheet("Times.xlsx", { name: ["One", "Two", "Three"][i]!, rows: [["Date", "Isha Jamaat"], ...dates.map((d, n) => [uk(d), times[n]!])] }));
const NOBODY = new Map<string, string>();

describe("sheets that disagree", () => {
  test("one sheet alone with a new time is the correction", () => {
    for (const [a, b, c] of [["20:00", "19:45", "19:45"], ["19:45", "19:45", "20:00"]] as const) {
      const { conflicts, clashes, patches } = outcome(sheets([MONDAY], [a], [b], [c]), saved(row(MONDAY)), NOBODY);
      expect([conflicts.map((s) => s.used), clashes, patches]).toEqual([[NEW], [], [{ date: MONDAY, isha_jamaat: NEW }]]);
    }
  });

  test.each<[string, string[], Map<string, DayRow>]>([
    ["the correction is on two sheets of three", ["20:00", "20:00", "19:45"], saved(row(MONDAY))],
    ["the saved time is on the first, and the others are old", ["20:00", "19:45", "19:45"], saved(row(MONDAY, NEW))],
    ["the day is new", ["20:00", "19:45", "19:45"], saved()],
  ])("when %s, the person says which is right", (_, [a, b, c], days) => {
    const open = sheets([MONDAY], [a!], [b!], [c!]);
    const [clash, ...more] = outcome(open, days, NOBODY).clashes;
    expect([more, clash!.right]).toEqual([[], undefined]);
    expect(clash!.choices).toEqual(a === b ? [["One", "Two"], ["Three"]] : [["One"], ["Two", "Three"]]);
    expect(outcome(open, days, new Map([[clash!.key, "One"]])).patches[0]!.isha_jamaat).toBe(NEW);
    expect(outcome(open, days, new Map([[clash!.key, "Three"]])).patches[0]!.isha_jamaat).toBe(OLD);
  });

  test("sheets that agree only sometimes are separate choices", () => {
    const { clashes } = outcome(sheets([MONDAY, TUESDAY], ["20:00", "20:00"], ["20:00", "19:45"], ["19:45", "19:45"]), saved(), NOBODY);
    expect(clashes.map((c) => [c.conflicts.length, c.choices])).toEqual([[2, [["One"], ["Two"], ["Three"]]]]);
  });
});

test("only the times that change are sent, so that what someone else has changed since stays", () => {
  const days = saved(row(MONDAY)), { date, ...times } = row(TUESDAY);
  const text = (r: DayRow): string[] => [uk(r.date), ...FIELDS.map((f) => (r[f] == null ? "" : `${Math.floor(r[f] / 60)}:${String(r[f] % 60).padStart(2, "0")}`))];
  const sheet = openSheet("Times.csv", { name: "Times.csv", rows: [["Date", ...FIELDS.map((f) => f.replace("_", " "))], text({ ...row(MONDAY), fajr_jamaat: 425 }), text(row(TUESDAY))] });
  const { jumuah: _, ...all } = times;
  expect(toSend(outcome([sheet], days, NOBODY), days)).toEqual([{ date: MONDAY, fajr_jamaat: 425 }, { date, ...all }]);
});

describe("dates without a year", () => {
  const open = (name: string, date = "4 Jan"): OpenSheet => openSheet(name, { name, rows: [["Date", "Isha Jamaat"], [date, "19:45"]] });

  test("have to be answered when nothing says which", () => {
    const sheet = open("Times.csv");
    expect([sheet.asks.year, sheet.likelyYear, unanswered(sheet)]).toEqual([true, undefined, true]);
  });
  test("take the year in the name, but it can still be changed", () => {
    const sheet = open("Made 15-12-2026.csv");
    expect([sheet.asks.year, sheet.likelyYear, unanswered(sheet)]).toEqual([true, 2026, false]);
  });
  test("aren’t asked about when they have one", () => {
    expect(open("Times 2026.csv", "4 Jan 2027").asks.year).toBe(false);
  });
});
