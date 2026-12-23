import { expect, test } from "vitest";
import writeWorkbook from "write-excel-file/node";
import first from "../../seed/2027.csv?raw";
import csv from "../../seed/2028.csv?raw";
import { makeYear } from "../../scripts/timetable-rules.ts";
import { ownSheets, readYear, templateSheet } from "../../scripts/year-files.ts";
import { openFile } from "../../src/client/admin/files.ts";
import { plan } from "../../src/shared/check.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import type { DayRow } from "../../src/shared/times.ts";

const rows = readYear(csv, "2028"), day = (date: string): number => rows.findIndex((r) => r.date === date) + 1;
const file = async (sheets: Parameters<typeof writeWorkbook>[0]): Promise<File> => new File([new Uint8Array(await writeWorkbook(sheets).toBuffer())], "Times.xlsx");
const readBack = async (sheets: Parameters<typeof writeWorkbook>[0]): Promise<DayRow[]> => {
  const { patches, conflicts } = mergeSheets((await openFile(await file(sheets))).map((sheet) => readSheet(sheet)));
  expect(conflicts).toEqual([]);
  return plan(new Map(), patches).rows;
};

// Every year that is there, so a new one is checked as soon as its file is.
const years = import.meta.glob<string>("../../seed/20??.csv", { query: "?raw", import: "default", eager: true });

test.each(Object.entries(years).map(([path, text]) => [path.slice(-8, -4), text]))("seed/%s.csv is what the rules give", (year, text) => {
  const { patches, conflicts } = mergeSheets([readSheet({ name: year, rows: readCsv(text) })]);
  expect(conflicts).toEqual([]);
  const { rows, problems } = plan(new Map(), patches);
  expect(problems).toEqual([]);
  expect(rows).toEqual(makeYear(Number(year), new Map(readYear(first, "2027").map((r) => [r.date, r]))));
});

test("the files in seed/ are found", () => {
  expect(Object.keys(years).length).toBeGreaterThanOrEqual(2);
});

test("the admin page reads the same year from the mosque’s own kind of file", async () => {
  expect(await readBack(ownSheets(rows))).toEqual(rows);
});

test("the Hijri dates are in Arabic, as in the mosque’s file", () => {
  const [, without, iqamah] = ownSheets(rows);
  expect(["2028-01-28", "2028-02-26", "2028-02-29"].map((date) => without!.data[day(date)]![8])).toEqual(["الجمعة 1 رمضان 1449", "السبت 1 شوّال 1449", "الثلاثاء 4 شوّال 1449"]);
  expect(iqamah!.data.slice(1).map((r) => r[7])).toEqual(without!.data.slice(1).map((r) => r[8]));
});

test("the import template has every time but Jumu’ah", async () => {
  expect(await readBack([templateSheet("2028", rows)])).toEqual(rows.map((r) => ({ ...r, jumuah: null })));
  expect(templateSheet("2028", rows).data[day("2028-02-29")]![0]).toEqual({ value: new Date("2028-02-29T00:00:00Z"), type: Date, format: "yyyy-mm-dd" });
});
