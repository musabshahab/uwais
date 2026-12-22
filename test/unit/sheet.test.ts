import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { mergeSheets, readCsv, readSheet, type Cell, type SheetOptions, type SheetReading } from "../../src/shared/sheet.ts";
import { FIELDS, addDays, isFriday, time24, toMs, type DayPatch, type Field } from "../../src/shared/times.ts";

const read = (rows: Cell[][], options?: SheetOptions, name = "Sheet1"): SheetReading => readSheet({ name, rows }, options);
const at = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** The time read from one cell under a heading, as 24-hour text, or the problem's text. Isha after midnight has a "+". */
function one(heading: string, cell: Cell, others: Cell[] = []): string | undefined {
  const { patches, problems } = read([["Date", heading], ...[cell, ...others].map((c, i) => [`${i + 1}/1/2027`, c])], { meaning: "begins" });
  if (problems.length) return problems[0]!.text;
  const minutes = Object.values(patches[0] ?? {})[1];
  return typeof minutes === "number" ? time24(minutes) + (minutes >= 1440 ? "+" : "") : undefined;
}

/** The field each heading is read as, in the order of the columns. */
const fields = (reading: SheetReading): Field[] => reading.columns.map((c) => c.field);

describe("the mosque's own files", () => {
  test.each([["December 2026", december, 10], ["2027", year, 365]])("%s: three sheets, no questions, no problems", (_, csv, count) => {
    const [, ...days] = readCsv(csv);
    const hijri = "الجمعة 23 رجب 1448";
    const pick = (order: (number | "hijri")[]): Cell[][] => days.map((d) => order.map((i) => (i === "hijri" ? hijri : d[i] || null)));
    const sheets = [
      { name: "Athan with overwrite", rows: [["date", "fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha", "fajr jamaat", "dhuhr jamaat", "asr jamaat", "maghrib jamaat", "isha jamaat", "jumuah jamaat"], ...days] },
      { name: "Athan without overwrite", rows: [["date", "fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha", "jumuah", "hijri", "fajr jamaat", "dhuhr jamaat", "asr jamaat", "maghrib jamaat", "isha jamaat"], ...pick([0, 1, 2, 3, 4, 5, 6, 12, "hijri", 7, 8, 9, 10, 11])] },
      { name: "Iqamah", rows: [["date", "fajr", "dhuhr", "asr", "maghrib", "isha", "jumuah", "hijri"], ...pick([0, 7, 8, 9, 10, 11, 12, "hijri"])] },
    ];
    const readings = sheets.map((s) => readSheet(s));
    expect(readings.map((r) => [r.readable, r.meaning, r.sure, r.columns.length, r.ignored, r.patches.length, r.problems])).toEqual([
      [true, "begins", true, 12, [], count, []],
      [true, "begins", true, 12, ["hijri"], count, []],
      [true, "jamaat", true, 6, ["hijri"], count, []],
    ]);
    const { patches, conflicts } = mergeSheets(readings);
    expect(conflicts).toEqual([]);
    expect(patches).toHaveLength(count);
    // What was read, written out again, is the file.
    expect(patches.map((p) => [p.date.split("-").reverse().join("/"), ...FIELDS.map((f) => (p[f] === undefined ? "" : time24(p[f])))])).toEqual(days);
  });

  test("a year is read without a wait", () => {
    const rows = readCsv(year), start = performance.now();
    readSheet({ name: "Athan", rows });
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe("finding the headings", () => {
  const day = ["1/1/2027", "06:49", "07:00", "08:28", "12:15", "12:45"];

  test("below titles and blank rows, with cells named as Excel names them", () => {
    const reading = read([["Masjid Uwais Prayer Timetable 2027"], [], [null, "January"], ["Date", "Fajr", "Sunrise"], ["1/1/2027", "6:49", "soon"]]);
    expect(reading.patches).toEqual([{ date: "2027-01-01", fajr: at("06:49") }]);
    expect(reading.problems).toEqual([{ level: "error", cell: "C5", text: "“soon” isn’t a time. Write it as a clock time, such as 19:45." }]);
  });

  test("not beyond the first thirty rows", () => {
    const blank = (n: number): Cell[][] => Array.from({ length: n }, () => []);
    expect(read([...blank(29), ["Date", "Fajr"], ["1/1/2027", "6:49"]]).readable).toBe(true);
    expect(read([...blank(30), ["Date", "Fajr"], ["1/1/2027", "6:49"]]).readable).toBe(false);
  });

  test.each<[string, Cell[][]]>([
    ["no rows", []],
    ["notes", [["Remember the clocks change on"], ["28/03/2027"]]],
    ["prayers without dates", [["Day", "Fajr", "Asr"], [1, "6:49", "1:35"]]],
    ["dates without prayers", [["Date", "Speaker"], ["1/1/2027", "The imam"]]],
    ["only an Islamic date", [["Hijri date", "Fajr"], ["23 Rajab", "6:49"]]],
  ])("a sheet with %s is not a timetable", (_, rows) => {
    expect(read(rows)).toEqual({ name: "Sheet1", readable: false, meaning: "begins", sure: false, columns: [], ignored: [], patches: [], problems: [] });
  });

  test.each<[string, Cell[][]]>([
    ["Begins and Jamaat under each prayer", [
      ["Date", "Fajr", null, "Sunrise", "Zuhr", null],
      [null, "Begins", "Jamaat", null, "Begins", "Jamaat"],
    ]],
    ["Start and Iqamah under each prayer, with the date in the lower row", [
      [null, "Fajr", null, null, "Dhuhr", null],
      ["Date", "Start", "Iqamah", "Sunrise", "Start", "Iqamah"],
    ]],
    ["Athan and Iqamah written without repeating the group in every merged cell", [
      ["Timetable 2027"],
      ["Date", "FAJR", "", "SUNRISE", "DHUHR", ""],
      ["", "Athan", "Iqamah", "", "Athan", "Iqamah"],
    ]],
  ])("two rows: %s", (_, headings) => {
    const reading = read([...headings, day]);
    expect(fields(reading)).toEqual(["fajr", "fajr_jamaat", "sunrise", "dhuhr", "dhuhr_jamaat"]);
    expect(reading).toMatchObject({ meaning: "begins", sure: true, ignored: [], problems: [] });
    expect(reading.patches).toEqual([{ date: "2027-01-01", fajr: at("06:49"), fajr_jamaat: at("07:00"), sunrise: at("08:28"), dhuhr: at("12:15"), dhuhr_jamaat: at("12:45") }]);
  });

  test("two rows: the prayers under Begins and Jamaat", () => {
    const reading = read([
      [null, "Prayer begins", null, null, "Jamaat", null, null, null],
      ["Date", "Fajr", "Sunrise", "Asr", "Fajr", "Asr", "Jumu’ah", "Notes"],
      ["1/1/2027", "6:49", "8:28", "1:35", "7:00", "2:30", "12:45", "Clear"],
    ]);
    expect(reading.columns).toEqual([
      { heading: "Prayer begins Fajr", field: "fajr" },
      { heading: "Prayer begins Sunrise", field: "sunrise" },
      { heading: "Prayer begins Asr", field: "asr" },
      { heading: "Jamaat Fajr", field: "fajr_jamaat" },
      { heading: "Jamaat Asr", field: "asr_jamaat" },
      { heading: "Jamaat Jumu’ah", field: "jumuah" },
    ]);
    expect(reading.ignored).toEqual(["Notes"]);
  });

  test("two rows: a khutbah beside the prayer, and a last column that belongs to no group", () => {
    const reading = read([
      ["Date", "Isha", null, "Jumu’ah", null, null],
      [null, "Begins", "Jamaat", "Khutbah", "Salah", "Notes"],
      ["1/1/2027", "17:29", "19:45", "12:30", "12:45", "Clear"],
    ]);
    expect(fields(reading)).toEqual(["isha", "isha_jamaat", "jumuah"]);
    expect(reading.ignored).toEqual(["Jumu’ah Khutbah", "Notes"]);
    expect(reading.patches[0]!.jumuah).toBe(at("12:45"));
  });
});

describe("naming the columns", () => {
  test.each<[Field, string[]]>([
    ["fajr", ["Fajr Begins", "FAJR", "Fajar", "Fajr Athan", "Fajr start", "fajr_adhan", "Azan Fajr", "Sehri ends", "Suhoor Ends", "Subh Sadiq", "Subh-e-Sadiq", "FajrBegins", "Fajr (beginning)", "الفجر"]],
    ["fajr_jamaat", ["Fajr Jama'at", "Fajr Jama’ah", "Fajr Iqamah", "Iqamah Fajr", "fajr_jamaat", "FajrJamaat", "FAJR\nJAMA‘AT", "Fajr Jamā‘ah", "Fajr Iqama", "Fajr congregation", "Subh Jamat", "Fajr Jamaat starts"]],
    ["sunrise", ["Sunrise", "Sun rise", "Shuruq", "Shurooq", "Shorook", "الشروق"]],
    ["dhuhr", ["Dhuhr", "Zuhr", "Zohar", "Zuhar", "Zohr", "Duhr", "Dhuhur", "Thuhr", "Ẓuhr", "Zuhr / Jumu'ah", "الظهر"]],
    ["asr", ["Asr", "Asar", "‘Asr", "Aṣr", "Asr 1st Mithl", "Asr (Hanafi)", "العصر"]],
    ["maghrib", ["Maghrib", "Magrib", "Maghreb", "Sunset", "Iftar", "المغرب"]],
    ["isha", ["Isha", "Esha", "Isha'a", "Ishā’", "`Isha", "العشاء"]],
    ["jumuah", ["Jummah", "Jumu'ah", "Jumuah", "Jumma", "Jumu’ah Jamaat", "Jumah", "الجمعة"]],
  ])("%s", (field, headings) => {
    for (const heading of headings) {
      const reading = read([["Date", heading], ["1/1/2027", "7:00"]], { meaning: "begins" });
      expect([heading, ...fields(reading)]).toEqual([heading, field]);
    }
  });

  test.each<[string, Cell[][]]>([
    ["alone", []],
    ["under a title", [["Masjid timetable, January 2027"]]],
  ])("“Jama’ah” after each prayer belongs to that prayer: %s", (_, above) => {
    const reading = read([...above, ["Date", "Day", "Fajr", "Jama'ah", "Sunrise", "Zuhr", "Jama'ah", "Asr", "Jama'ah", "Maghrib", "Jama'ah", "Isha", "Jama'ah"],
      ["1/1/2027", "Fri", "6:49", "7:00", "8:28", "12:15", "12:45", "1:35", "2:30", "3:50", "3:55", "5:29", "7:45"]]);
    expect(fields(reading)).toEqual(["fajr", "fajr_jamaat", "sunrise", "dhuhr", "dhuhr_jamaat", "asr", "asr_jamaat", "maghrib", "maghrib_jamaat", "isha", "isha_jamaat"]);
    expect(reading.patches[0]).toMatchObject({ fajr_jamaat: at("07:00"), dhuhr_jamaat: at("12:45"), isha_jamaat: at("19:45") });
    expect([reading.sure, reading.problems]).toEqual([true, []]);
  });

  test("a column of times that nobody can place is pointed out, unless the site has no use for it", () => {
    const reading = read([["Date", "Fajr", "J", "Zawal", "Notes"], ["1/1/2027", "6:49", "7:45", "12:10", "Bank holiday"]], undefined, "Athan");
    expect(reading.ignored).toEqual(["J", "Zawal", "Notes"]);
    expect(reading.problems.map((p) => [p.level, p.cell])).toEqual([["warning", "C1"]]);
    expect(reading.problems[0]!.text).toContain("“J” isn’t used, because it isn’t clear which prayer it is for.");
  });

  test("a misspelt prayer’s jamaat is not taken for the one before it", () => {
    const reading = read([["Date", "Fajr", "Fajr Jamaat", "Ihsa Jamaat"], ["1/1/2027", "6:49", "7:00", "19:45"]]);
    expect(reading.patches).toEqual([{ date: "2027-01-01", fajr: at("06:49"), fajr_jamaat: at("07:00") }]);
    expect(reading.problems.map((p) => [p.level, p.cell])).toEqual([["warning", "D1"]]);
  });

  test("anything else is listed and left alone", () => {
    const names = ["Day", "Hijri", "Islamic Date", "Hijri date", "Rajab / Shaban", "Jumada II", "Khutbah", "Fajr ends", "Isha ends", "Zawal", "Ishraq", "Moon"];
    const reading = read([["Date", "Fajr", ...names, null], ["1/1/2027", "6:49", ...names.map(() => "???"), "stray"]]);
    expect(reading.ignored).toEqual(names);
    expect(reading.problems).toEqual([]);
    expect(reading.patches).toEqual([{ date: "2027-01-01", fajr: at("06:49") }]);
  });

  test("two times for Asr: the first is used, and a warning says so", () => {
    const reading = read([["Date", "Sunrise", "Asr 1st Mithl", "Asr 2nd Mithl", "Asr Jamaat"], ["1/1/2027", "08:28", "13:35", "14:10", "14:30"]]);
    expect(reading.patches).toEqual([{ date: "2027-01-01", sunrise: at("08:28"), asr: at("13:35"), asr_jamaat: at("14:30") }]);
    expect(reading.ignored).toEqual(["Asr 2nd Mithl"]);
    expect(reading.problems).toEqual([{
      level: "warning", cell: "D1",
      text: "“Asr 1st Mithl” and “Asr 2nd Mithl” both hold Asr times. “Asr 1st Mithl” (column C) is used. If that is the wrong one, delete column C and choose the file again.",
    }]);
  });

  test("two times for Asr under one heading", () => {
    const reading = read([["Date", "Asr", null, null], [null, "1st Mithl", "2nd Mithl", "Jamaat"], ["1/1/2027", "13:35", "14:10", "14:30"]]);
    expect(reading.patches).toEqual([{ date: "2027-01-01", asr: at("13:35"), asr_jamaat: at("14:30") }]);
    expect(reading.problems).toHaveLength(1);
  });

  test("two times for Asr when no other prayer has a second row of headings", () => {
    const reading = read([["Date", "Sunrise", "Asr", null, "Isha"], [null, null, "Shafi", "Hanafi", null], ["1/1/2027", "08:28", "13:35", "14:10", "17:29"]]);
    expect(reading.patches).toEqual([{ date: "2027-01-01", sunrise: at("08:28"), asr: at("13:35"), isha: at("17:29") }]);
    expect(reading.ignored).toEqual(["Asr Hanafi"]);
    expect(reading.problems).toHaveLength(1);
  });

  test("a prayer’s own name comes before another name for it", () => {
    const reading = read([["Date", "Sehri ends", "Fajr begins"], ["1/1/2027", "6:39", "6:49"]]);
    expect(reading.patches[0]!.fajr).toBe(at("06:49"));
    expect(reading.problems.map((p) => p.level)).toEqual(["warning"]);
  });

  test("the Jumu’ah jamaat comes before its athan, without a warning", () => {
    const reading = read([["Date", "Fajr begins", "Jumuah Athan", "Jumuah Jamaat"], ["1/1/2027", "6:49", "12:15", "12:45"]]);
    expect(reading.patches[0]!.jumuah).toBe(at("12:45"));
    expect(reading.problems).toEqual([]);
  });
});

describe("what plain columns hold", () => {
  const table = (...headings: string[]): Cell[][] => [["Date", ...headings], ["1/1/2027", ...headings.map(() => "7:00")]];
  const meaning = (rows: Cell[][], name?: string, options?: SheetOptions): [string, boolean] => {
    const r = read(rows, options, name);
    return [r.meaning, r.sure];
  };

  test("the sheet’s name says", () => {
    for (const name of ["Iqamah", "iqama 2027.csv", "Jamaat times", "Jama'at", "Congregation"]) expect(meaning(table("Fajr", "Asr"), name)).toEqual(["jamaat", true]);
    for (const name of ["Athan", "Adhan 2027.csv", "azan_times", "Beginning times", "Start"]) expect(meaning(table("Fajr", "Asr"), name)).toEqual(["begins", true]);
    expect(meaning(table("Fajr", "Asr"), "Athan and Iqamah")).toEqual(["begins", false]);
  });

  test("a Sunrise column says nothing, because jamaat timetables have one too", () => {
    expect(meaning(table("Fajr", "Sunrise", "Asr"), "Iqamah")).toEqual(["jamaat", true]);
    expect(meaning(table("Fajr", "Sunrise", "Asr"))).toEqual(["begins", false]);
  });

  test("headings come before the name", () => {
    expect(meaning(table("Fajr", "Fajr Jamaat", "Asr", "Asr Jamaat"), "Iqamah")).toEqual(["begins", true]);
    expect(fields(read(table("Fajr Athan", "Fajr", "Asr Athan", "Asr"), undefined, "Athan"))).toEqual(["fajr", "fajr_jamaat", "asr", "asr_jamaat"]);
  });

  test.each(["Jama’ah", "Jama'ah", "Jamaah", "jamaat", "Jamā‘at", "Jamat", "Iqamah"])("“Fajr %s” is not when Fajr begins", (word) => {
    expect(fields(read(table("Fajr", `Fajr ${word}`, "Jumu’ah Athan", `Jumu’ah ${word}`, "Asr", word)))).toEqual(["fajr", "fajr_jamaat", "jumuah", "asr", "asr_jamaat"]);
  });

  test("jamaat columns elsewhere in the sheet leave the plain ones to be beginnings", () => {
    expect(meaning(table("Fajr", "Asr", "Isha Jamaat"))).toEqual(["begins", true]);
  });

  test("otherwise it is a guess, which the person can settle", () => {
    expect(meaning(table("Fajr", "Asr"))).toEqual(["begins", false]);
    const asked = read(table("Fajr", "Asr", "Jumuah"), { meaning: "jamaat" });
    expect([asked.meaning, asked.sure, fields(asked)]).toEqual(["jamaat", true, ["fajr_jamaat", "asr_jamaat", "jumuah"]]);
  });

  test("a Jumu’ah jamaat says nothing about the other columns", () => {
    expect(read([["Date", "Fajr", "Isha", "Jumuah Jamaat"], ["1/1/2027", "7:00", "7:45", "12:45"]]).sure).toBe(false);
  });

  test("a title that speaks of jamaats is a reason to ask", () => {
    const { meaning, sure } = read([["JAMA'AH TIMES FEBRUARY 2027"], ["Date", "Fajr", "Sunrise", "Isha"], ["1/2/2027", "7:00", "8:00", "7:45"]]);
    expect([meaning, sure]).toEqual(["jamaat", false]);
  });

  test("“Sehri ends” beside Fajr doesn’t make Fajr a jamaat", () => {
    expect(meaning(table("Sehri ends", "Fajr", "Asr"))).toEqual(["begins", false]);
  });
});

describe("dates", () => {
  const dates = (cells: Cell[], options?: SheetOptions, name?: string): string[] => {
    const { patches, problems } = read([["Date", "Fajr"], ...cells.map((c) => [c, "6:49"])], options, name);
    return [...patches.map((p) => p.date), ...problems.map((p) => `${p.level} ${p.cell}: ${p.text}`)];
  };

  test.each<[Cell]>([
    [new Date(Date.UTC(2027, 0, 5))], [new Date(Date.UTC(2027, 0, 5, 18))], [46392], ["46392"], ["05/01/2027"], ["5-1-27"], ["5.1.2027"], ["2027-01-05"], ["2027/1/5"], ["2027-01-05 00:00:00"],
    ["2027-01-05T00:00:00Z"], ["5 Jan 2027"], ["5-Jan-27"], ["Tue 5 January 2027"], ["Tuesday, 5th January 2027"], ["Tue 05/01/2027"], ["5th of January 2027"], ["January 5, 2027"], ["JAN 5 2027"], [" 05/01/2027 "], ["05/01/2027 (Tue)"],
  ])("%s is 5 January 2027", (cell) => {
    expect(dates([cell])).toEqual(["2027-01-05"]);
  });

  test("the whole sheet settles whether the day or the month comes first", () => {
    expect(dates(["01/02/2027", "13/02/2027"])).toEqual(["2027-02-01", "2027-02-13"]);
    expect(dates(["01/02/2027", "01/13/2027"])).toEqual(["2027-01-02", "2027-01-13"]);
    expect(dates(["01/02/2027", "03/02/2027"])).toEqual(["2027-02-01", "2027-02-03"]);
    expect(dates(["01/02/2027", "03/02/2027"], { dateOrder: "mdy" })).toEqual(["2027-01-02", "2027-03-02"]);
    expect(dates(["13/02/2027"], { dateOrder: "mdy" })).toEqual(["error A2: “13/02/2027” isn’t a real date when it is read as month, day, year."]);
  });

  test("with evidence for both, the cells that don’t fit day first are errors", () => {
    expect(dates(["13/02/2027", "02/14/2027", "15/02/2027"])).toEqual([
      "2027-02-13", "2027-02-15", "error A3: “02/14/2027” isn’t a real date when it is read as day, month, year.",
    ]);
  });

  test("a date that Excel may have turned round is worth a look", () => {
    const mixed = dates([new Date(Date.UTC(2027, 10, 1)), new Date(Date.UTC(2027, 11, 1)), "13/01/2027", "14/01/2027"]);
    expect(mixed.slice(0, 4)).toEqual(["2027-11-01", "2027-12-01", "2027-01-13", "2027-01-14"]);
    expect(mixed[4]).toMatch(/^warning A4: Some dates here, such as “13\/01\/2027”, are text/);
    expect(dates([new Date(Date.UTC(2027, 0, 12)), new Date(Date.UTC(2027, 0, 14)), "15/01/2027"])).toHaveLength(3);
  });

  test("dates that aren’t in the calendar", () => {
    expect(dates(["31/02/2027", "29/02/2028", "29 Feb 2027"])).toEqual([
      "2028-02-29",
      "error A2: “31/02/2027” isn’t a real date when it is read as day, month, year.",
      "error A4: “29 Feb 2027” isn’t a real date.",
    ]);
    expect(dates(["1", 1, "Eid"])).toEqual(["error A2: “1” isn’t a date. Write it like 22/12/2026.", "error A3: “1” isn’t a date. Write it like 22/12/2026.", "error A4: “Eid” isn’t a date. Write it like 22/12/2026."]);
  });

  describe("without a year", () => {
    test("the year asked for", () => {
      expect(dates(["Tue Dec 22", "Wed 23 December"], { year: 2026 })).toEqual(["2026-12-22", "2026-12-23"]);
      expect(dates(["22/12", "5/1"], { year: 2026 })).toEqual(["2026-12-22", "2027-01-05"]);
    });
    test("the other rows", () => {
      expect(dates(["1 Jan 2027", "2 Jan", "31 Dec"])).toEqual(["2027-01-01", "2027-01-02", "2027-12-31"]);
      expect(dates(["30 Dec", "31 Dec", "1 Jan 2027", "2 Jan"])).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    });
    test("the sheet’s name", () => {
      expect(dates(["30 Dec", "31 Dec", "1 Jan"], {}, "Timetable_2026.csv")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
    });
    test("nowhere to find it: one error, not one for every row", () => {
      expect(dates(["Tue Dec 22", "Wed Dec 23"])).toEqual([
        "error A2: The year is missing: this sheet has dates like “Tue Dec 22”. Write them like 22/12/2026, or put the year in the sheet’s name.",
      ]);
    });
  });
});

describe("times", () => {
  const time = (text: string): Date => new Date(Date.UTC(1899, 11, 31) + at(text) * 6e4);

  test.each<[Cell, string]>([
    ["06:49", "06:49"], ["6:49", "06:49"], ["6.49", "06:49"], ["0649", "06:49"], ["649", "06:49"], ["06:49:00", "06:49"], ["6:49 am", "06:49"], ["6:49AM", "06:49"], ["6:49 a.m.", "06:49"], [" 06:49 ", "06:49"],
    [0.28402777777, "06:49"], ["0.28402777777", "06:49"], [409 / 1440, "06:49"], [6.49, "06:49"], [649, "06:49"], [time("06:49"), "06:49"], [new Date(Date.UTC(1904, 0, 1, 6, 49)), "06:49"], [new Date(Date.UTC(2027, 0, 1, 6, 49)), "06:49"],
    ["12:50", "00:50"], [0, "00:00"],
  ])("Fajr %s", (cell, expected) => expect(one("Fajr", cell)).toBe(expected));

  test.each<[string, Cell, string]>([
    ["Sunrise", "8:28", "08:28"],
    ["Dhuhr", "12:15", "12:15"], ["Dhuhr", "11:55", "11:55"], ["Dhuhr", "1:15", "13:15"], ["Dhuhr", 1.3, "13:30"], ["Dhuhr", "7:15", "07:15"], ["Dhuhr", "12:15 am", "00:15"],
    ["Jumuah", "1:30", "13:30"], ["Jumuah", "12:45", "12:45"],
    ["Asr", "1:35", "13:35"], ["Asr", "13:35", "13:35"], ["Asr", 135, "13:35"], ["Asr", "1:35 p.m.", "13:35"], ["Asr", "12:50", "12:50"], ["Asr", time("01:35"), "13:35"],
    ["Maghrib", "9:51", "21:51"], ["Maghrib", "9:51 pm", "21:51"], ["Maghrib", "2151", "21:51"], ["Maghrib", 0.910416666, "21:51"],
    ["Isha", "5:29", "17:29"], ["Isha", "11:20", "23:20"], ["Isha", "7 pm", "19:00"], ["Isha", "23:59", "23:59"],
    ["Isha", "12:10", "00:10+"], ["Isha", "00:10", "00:10+"], ["Isha", "0:10", "00:10+"], ["Isha", "12:10 am", "00:10+"], ["Isha", "1:05", "01:05+"], ["Isha", "3:59 am", "03:59+"], ["Isha", time("00:10"), "00:10+"],
  ])("%s %s is %s", (heading, cell, expected) => expect(one(heading, cell)).toBe(expected));

  test("a jamaat follows the same rules as its prayer", () => {
    const { patches } = read([["Date", "Fajr Jamaat", "Dhuhr Jamaat", "Asr Jamaat", "Maghrib Jamaat", "Isha Jamaat"], ["1/6/2027", "3:30", "1:30", "6:30", "9:40", "12:15"]]);
    expect(patches).toEqual([{ date: "2027-06-01", fajr_jamaat: at("03:30"), dhuhr_jamaat: at("13:30"), asr_jamaat: at("18:30"), maghrib_jamaat: at("21:40"), isha_jamaat: 1455 }]);
  });

  test("each column has its own clock: 24-hour beginnings beside 12-hour jamaats", () => {
    const { patches } = read([["Date", "Asr", "Asr Jamaat", "Isha", "Isha Jamaat"], ["1/1/2027", "13:35", "2:30", "17:29", "7:45"], ["2/1/2027", "13:36", "2:30", "17:30", "7:45"]]);
    expect(patches[1]).toEqual({ date: "2027-01-02", asr: at("13:36"), asr_jamaat: at("14:30"), isha: at("17:30"), isha_jamaat: at("19:45") });
  });

  test("a slip in a 24-hour column is not quietly moved to the afternoon, where nobody would see it", () => {
    expect(one("Asr", "04:30", ["14:30", "14:30"])).toBe("04:30");
    expect(one("Isha", "12:10", ["22:50", "22:51"])).toBe("12:10");
    expect(one("Dhuhr", "01:15", ["13:15", "13:15"])).toBe("01:15");
  });

  test("one 24-hour time in a 12-hour column changes nothing else", () => {
    expect(one("Asr", "2:30", ["14:30", "2:30"])).toBe("14:30");
  });

  test("an Isha column that crosses midnight, on either clock", () => {
    const isha = (cells: Cell[]): (number | undefined)[] => read([["Date", "Isha"], ...cells.map((c, i) => [`${i + 1}/6/2027`, c])]).patches.map((p) => p.isha);
    const expected = [1435, 1439, 1442, 1505];
    expect(isha(["23:55", "23:59", "00:02", "01:05"])).toEqual(expected);
    expect(isha(["11:55", "11:59", "12:02", "1:05"])).toEqual(expected);
    expect(isha(["11:55 pm", "11:59 pm", "12:02 am", "1:05 am"])).toEqual(expected);
  });

  test("Excel shortens 7.30 to 7.3 and 8.00 to 8", () => {
    const { patches } = read([["Date", "Isha Jamaat"], ["1/1/2027", 7.3], ["2/1/2027", 7.45], ["3/1/2027", 8]]);
    expect(patches.map((p) => time24(p.isha_jamaat!))).toEqual(["19:30", "19:45", "20:00"]);
  });

  test.each<[Cell]>([[null], [undefined], [""], ["  "], ["-"], ["–"], ["—"], ["n/a"], ["N/A"]])("%s leaves the time as it is", (cell) => {
    expect(read([["Date", "Fajr", "Asr"], ["1/1/2027", "6:49", cell]])).toMatchObject({ patches: [{ date: "2027-01-01", fajr: 409 }], problems: [] });
  });
  test("a blank is left out, not stored", () => {
    expect(Object.keys(read([["Date", "Fajr", "Asr"], ["1/1/2027", "6:49", "-"]]).patches[0]!)).toEqual(["date", "fajr"]);
  });

  test.each<[Cell, string]>([
    ["+5", "+5"], ["Sunset + 5", "Sunset + 5"], ["25:10", "25:10"], ["6:75", "6:75"], ["5", "5"], [5, "5"], [6.789, "6.789"], [-3, "-3"], [2460, "2460"], [true, "true"], ["6:49*", "6:49*"], ["6:4", "6:4"],
    [new Date(Date.UTC(2027, 4, 30)), "30/05/2027"],
  ])("%s is not a time", (cell, quoted) => {
    expect(one("Maghrib Jamaat", cell)).toBe(`“${quoted}” isn’t a time. Write it as a clock time, such as 19:45.`);
  });

  test("the problem names the cell, past column Z too", () => {
    const wide: Cell[] = [...Array<string>(27).fill("x"), "Isha"];
    const { problems } = read([["Date", ...wide], ["1/1/2027", ...Array<null>(27).fill(null), "+90"]]);
    expect(problems.map((p) => p.cell)).toEqual(["AC2"]);
  });
});

describe("rows", () => {
  test("month titles, notes and repeated headings are passed over", () => {
    const reading = read([
      ["Date", "Fajr", "Asr"],
      ["January 2027"],
      ["1/1/2027", "6:49", "13:35"],
      [],
      ["Clocks go forward in March", null, null],
      [null, "All times are UK time", null],
      ["Feb 27", null, null],
      ["Date", "Fajr", "Asr"],
      ["1/2/2027", "6:21", "14:15"],
      ["2/2/2027", null, "-"],
    ]);
    expect(reading.problems).toEqual([]);
    expect(reading.patches.map((p) => p.date)).toEqual(["2027-01-01", "2027-02-01"]);
  });

  test("times without a date are an error", () => {
    expect(read([["Date", "Fajr"], ["1/1/2027", "6:49"], [null, "6:48"], ["Average", "6:20"]]).problems).toEqual([
      { level: "error", cell: "A3", text: "This row has times but no date." },
      { level: "error", cell: "A4", text: "“Average” isn’t a date. Write it like 22/12/2026." },
    ]);
  });

  test("the same day twice is fine when it says the same, and an error naming both rows when it doesn’t", () => {
    const rows = (second: string): Cell[][] => [["Date", "Fajr", "Asr"], ["1/1/2027", "6:49", "13:35"], ["2/1/2027", "6:48", "13:36"], ["Fri 1 Jan 2027", second, "1:35 pm"]];
    expect(read(rows("06:49"))).toMatchObject({ problems: [], patches: [{ date: "2027-01-01", fajr: 409, asr: 815 }, { date: "2027-01-02" }] });
    expect(read(rows("06:50")).problems).toEqual([
      { level: "error", cell: "A4", text: "01/01/2027 is here twice, in rows 2 and 4, with different times. Correct one of them, or delete it." },
    ]);
  });

  test("Jumu’ah on every day keeps only the Fridays", () => {
    const dates = Array.from({ length: 14 }, (_, i) => addDays("2027-01-01", i));
    const { patches, problems } = read([["Date", "Fajr", "Jumuah"], ...dates.map((d) => [d, "6:49", "12:45"])]);
    expect(problems).toEqual([]);
    expect(patches).toHaveLength(14);
    expect(patches.filter((p) => p.jumuah !== undefined).map((p) => p.date)).toEqual(dates.filter((d) => isFriday(toMs(d))));
  });

  test("Jumu’ah on one wrong day is kept, for the check to point out", () => {
    const { patches } = read([["Date", "Fajr", "Jumuah"], ["1/1/2027", "6:49", "12:45"], ["2/1/2027", "6:48", "12:45"], ["3/1/2027", "6:48", null], ["4/1/2027", "6:48", null]]);
    expect(patches.map((p) => p.jumuah)).toEqual([765, 765, undefined, undefined]);
  });

  test("so is a wrong day in a list of Fridays only", () => {
    const { patches, problems } = read([["Date", "Jumuah"], ["2/4/2027", "1:45"], ["9/4/2027", "1:45"], ["15/4/2027", "1:45"]]);
    expect(patches.map((p) => p.date)).toEqual(["2027-04-02", "2027-04-09", "2027-04-15"]);
    expect(problems).toEqual([]);
  });

  test("a column that is empty on some days is pointed out, because merged cells and failed formulas look like that", () => {
    const { patches, problems } = read([["Date", "Fajr", "Fajr Jamaat", "Jumuah"],
      ["1/1/2027", "6:49", "7:00", "12:45"], ["2/1/2027", "6:48", null, null], ["3/1/2027", "6:48", "soon", null], ["8/1/2027", "6:46", "7:00", ""]]);
    expect(patches).toHaveLength(4);
    expect(problems.map((p) => `${p.level} ${p.cell} ${p.text}`)).toEqual([
      "error C4 “soon” isn’t a time. Write it as a clock time, such as 19:45.",
      "warning C1 “Fajr Jamaat” is empty on 1 of the 4 days here. Days that are saved already keep the time they have.",
      "warning D1 “Jumuah” is empty on 1 of the 2 Fridays here. Days that are saved already keep the time they have.",
    ]);
  });
});

describe("joining sheets", () => {
  const sheet = (name: string, ...patches: DayPatch[]): SheetReading => ({ name, readable: true, meaning: "begins", sure: true, columns: [], ignored: [], patches, problems: [] });

  test("by date, in order, each adding what the others lack", () => {
    const readings = [sheet("Athan", { date: "2027-01-02", fajr: 408 }, { date: "2027-01-01", fajr: 409 }), sheet("Iqamah", { date: "2027-01-01", fajr_jamaat: 420 })];
    expect(mergeSheets(readings)).toEqual({ patches: [{ date: "2027-01-01", fajr: 409, fajr_jamaat: 420 }, { date: "2027-01-02", fajr: 408 }], conflicts: [] });
    expect(readings[0]!.patches[1]).toEqual({ date: "2027-01-01", fajr: 409 });
  });

  test("a clash is listed only when the values differ, and the later sheet wins", () => {
    const { patches, conflicts } = mergeSheets([
      sheet("A", { date: "2027-01-01", fajr: 409, asr: 815 }),
      sheet("B", { date: "2027-01-01", fajr: 409, asr: 816 }),
      sheet("C", { date: "2027-01-01", asr: 815 }),
    ]);
    expect(patches).toEqual([{ date: "2027-01-01", fajr: 409, asr: 815 }]);
    expect(conflicts).toEqual([{ date: "2027-01-01", field: "asr", says: [{ sheet: "A", minutes: 815 }, { sheet: "B", minutes: 816 }, { sheet: "C", minutes: 815 }] }]);
  });

  test("nothing to join", () => {
    expect(mergeSheets([])).toEqual({ patches: [], conflicts: [] });
  });
});

describe("CSV", () => {
  test.each<[string, string, string[][]]>([
    ["plain", "a,b\n1,2\n", [["a", "b"], ["1", "2"]]],
    ["Windows line ends and no last one", "a,b\r\n1,2", [["a", "b"], ["1", "2"]]],
    ["old Mac line ends", "a,b\r1,2\r", [["a", "b"], ["1", "2"]]],
    ["a byte order mark", "\uFEFFa,b", [["a", "b"]]],
    ["quotes", '"a, b","say ""hi""","two\r\nlines"\n1,,"";', [["a, b", 'say "hi"', "two\r\nlines"], ["1", "", ";"]]],
    ["a quote inside a word", 'Jama"at,b', [['Jama"at', "b"]]],
    ["semicolons", "Masjid Uwais, 2027;;\nDate;Fajr;Asr\n1/1/2027;6:49;13:35", [["Masjid Uwais, 2027", "", ""], ["Date", "Fajr", "Asr"], ["1/1/2027", "6:49", "13:35"]]],
    ["tabs", "a\tb\n1\t", [["a", "b"], ["1", ""]]],
    ["blank rows, which keep their place", "a\n\nb\n", [["a"], [""], ["b"]]],
    ["nothing", "", []],
  ])("%s", (_, text, expected) => expect(readCsv(text)).toEqual(expected));
});
