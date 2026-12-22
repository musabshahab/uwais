import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import writeWorkbook from "write-excel-file/universal-single-thread";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { FileProblem, openFile, workbook } from "../../src/client/admin/files.ts";
import { plan } from "../../src/shared/check.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import type { DayRow } from "../../src/shared/times.ts";

const { rows } = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches);

const saved = async (days: DayRow[]): Promise<File> => new File([await writeWorkbook(workbook(days)).toArrayBuffer()], "Prayer times.xlsx");
const problem = async (file: File): Promise<string> => {
  const error: unknown = await openFile(file).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(FileProblem);
  return (error as FileProblem).message;
};

describe("a timetable saved as Excel and opened again", () => {
  test("is the same timetable", async () => {
    const readings = (await openFile(await saved(rows))).map((sheet) => readSheet(sheet));
    expect(readings.map((r) => [r.name, r.meaning, r.sure, r.ignored, r.problems])).toEqual([
      ["Athan with overwrite", "begins", true, [], []],
      ["Athan without overwrite", "begins", true, ["hijri"], []],
      ["Iqamah", "jamaat", true, ["hijri"], []],
    ]);
    const { patches, conflicts } = mergeSheets(readings);
    expect(conflicts).toEqual([]);
    expect(plan(new Map(), patches).rows).toEqual(rows);
  });

  test("even with gaps and an Isha after midnight", async () => {
    const odd = rows.slice(180, 190).map((r, i) => ({ ...r, isha: 1435 + i, isha_jamaat: 1500 + i, asr_jamaat: i === 3 ? null : r.asr_jamaat }));
    const { patches } = mergeSheets((await openFile(await saved(odd))).map((sheet) => readSheet(sheet)));
    expect(plan(new Map(), patches).rows).toEqual(odd);
  });

  test("looks like the mosque’s own file, with the Hijri date in English", async () => {
    const [first, second, third] = await openFile(await saved(rows.slice(3, 4)));
    expect(first!.rows).toEqual([
      ["date", "fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha", "fajr jamaat", "dhuhr jamaat", "asr jamaat", "maghrib jamaat", "isha jamaat", "jumuah jamaat"],
      ["25/12/2026", "06:48", "08:28", "12:11", "13:29", "15:43", "17:24", "07:00", "12:45", "14:30", "15:48", "19:45", "12:45"],
    ]);
    expect(second!.rows).toEqual([
      ["date", "fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha", "jumuah", "hijri", "fajr jamaat", "dhuhr jamaat", "asr jamaat", "maghrib jamaat", "isha jamaat"],
      ["25/12/2026", "06:48", "08:28", "12:11", "13:29", "15:43", "17:24", "12:45", "Friday 16 Rajab 1448", "07:00", "12:45", "14:30", "15:48", "19:45"],
    ]);
    expect(third!.rows).toEqual([
      ["date", "fajr", "dhuhr", "asr", "maghrib", "isha", "jumuah", "hijri"],
      ["25/12/2026", "07:00", "12:45", "14:30", "15:48", "19:45", "12:45", "Friday 16 Rajab 1448"],
    ]);
  });

  test("without any days is a blank one to fill in", async () => {
    const sheets = await openFile(await saved([]));
    expect(sheets.map((s) => s.rows.length)).toEqual([1, 1, 1]);
    expect(sheets.map((s) => readSheet(s)).every((r) => r.readable && r.sure && !r.patches.length && !r.problems.length)).toBe(true);
  });
});

describe("opening", () => {
  test("cells that Excel stores as dates and times", async () => {
    const time = (h: number, m: number) => ({ value: new Date(Date.UTC(1899, 11, 31, h, m)), format: "hh:mm" });
    const data = [["Date", "Fajr", "Isha"], [{ value: new Date(Date.UTC(2027, 0, 5)), format: "dd/mm/yyyy" }, time(6, 48), time(17, 33)]];
    const [sheet] = await openFile(new File([await writeWorkbook([{ sheet: "Athan", data }]).toArrayBuffer()], "a.xlsx"));
    expect(readSheet(sheet!)).toMatchObject({ problems: [], patches: [{ date: "2027-01-05", fajr: 408, isha: 1053 }] });
  });

  test("a sheet without a name of its own goes by the file’s", async () => {
    const data = [["Date", "Fajr"], ["1 Jan", "7:00"]];
    const open = async (...names: string[]) => openFile(new File([await writeWorkbook(names.map((sheet) => ({ sheet, data }))).toArrayBuffer()], "Iqamah 2027.xlsx"));
    const [only] = await open("Sheet1");
    expect(only!.name).toBe("Iqamah 2027.xlsx");
    expect(readSheet(only!)).toMatchObject({ meaning: "jamaat", sure: true, patches: [{ date: "2027-01-01", fajr_jamaat: 420 }] });
    expect((await open("Sheet1", "Athan")).map((s) => s.name)).toEqual(["Iqamah 2027.xlsx, Sheet1", "Athan"]);
  });

  test("CSV in the encodings Excel writes", async () => {
    const text = "Date,Jumu’ah\r\n1/1/2027,12:45\r\n", expected = [{ name: "a.csv", rows: [["Date", "Jumu’ah"], ["1/1/2027", "12:45"]] }];
    const utf8 = new TextEncoder().encode("\uFEFF" + text);
    const windows = Uint8Array.from(text, (c) => (c === "’" ? 0x92 : c.charCodeAt(0)));
    const utf16 = new Uint8Array(Uint16Array.from("\uFEFF" + text, (c) => c.charCodeAt(0)).buffer);
    for (const bytes of [utf8, windows, utf16]) expect(await openFile(new File([bytes], "a.csv"))).toEqual(expected);
    expect((await openFile(new File(["Date\tFajr"], "Times.TXT")))[0]!.rows).toEqual([["Date", "Fajr"]]);
  });

  test("other files say what to do", async () => {
    expect(await problem(new File(["x"], "2027.xls"))).toBe("This is an old .xls file. Open it in Excel, choose Save As, pick “Excel Workbook (.xlsx)”, and try again.");
    expect(await problem(new File(["x"], "2027.ODS"))).toContain("choose Save As");
    expect(await problem(new File(["x"], "2027.numbers"))).toContain("Export To");
    expect(await problem(new File(["x"], "2027.pdf"))).toContain("PDF");
    expect(await problem(new File(["x"], "photo.jpeg"))).toContain("CSV");
    expect(await problem(new File(["x"], "timetable"))).toContain("CSV");
  });

  test("a workbook that is damaged, locked or not one at all", async () => {
    const whole = new Uint8Array(await (await saved(rows.slice(0, 5))).arrayBuffer());
    for (const bytes of [new Uint8Array(), new Uint8Array([1, 2, 3]), new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1]), whole.slice(0, 900)]) {
      expect(await problem(new File([bytes], "a.xlsx"))).toMatch(/^This file couldn’t be opened\. It may be damaged, or locked with a password\. Open it in Excel/);
    }
  });
});

test("neither Excel library is loaded until it is needed, so that the admin page stays light", async () => {
  const source = await readFile(new URL("../../src/client/admin/files.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/^import .*(read|write)-excel-file/m);
});
