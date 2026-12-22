/** Opening the spreadsheet a person picks, and making one for them to download. */

import { BEGINS, JAMAAT, formatDay, time24, toMs, type DayRow, type Field } from "../../shared/times.ts";
import { readCsv, type SheetInput } from "../../shared/sheet.ts";
import { hijriText } from "../../shared/words.ts";

/** The file can't be read. The message says what to do about it. */
export class FileProblem extends Error {}

const SAVE_AS = "Open it in Excel, choose Save As, pick “Excel Workbook (.xlsx)”, and try again.";

const OTHER_KINDS: Record<string, string> = {
  xls: `This is an old .xls file. ${SAVE_AS}`,
  xlsb: `This is an .xlsb file. ${SAVE_AS}`,
  ods: "This is an .ods file from LibreOffice or OpenOffice. Open it there, choose Save As, pick “Excel (.xlsx)”, and try again.",
  numbers: "This is a Numbers file. Open it in Numbers, choose File, Export To, Excel, and try again with the file that makes.",
  pdf: "Times can’t be read from a PDF. Ask whoever made it for the spreadsheet it came from, or type the times into the blank spreadsheet from this page.",
};
const UNKNOWN_KIND = "Times can’t be read from this kind of file. Save the timetable as an Excel Workbook (.xlsx) or a CSV file, and try again.";

/** Every sheet of an Excel workbook, or the one sheet of a CSV file. */
export async function openFile(file: File): Promise<SheetInput[]> {
  const kind = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? "";
  if (kind === "csv" || kind === "tsv" || kind === "txt") return [{ name: file.name, rows: readCsv(decode(await file.arrayBuffer())) }];
  if (kind !== "xlsx" && kind !== "xlsm") throw new FileProblem(OTHER_KINDS[kind] ?? UNKNOWN_KIND);
  // This build does its work without a blob: worker, which the site's content security policy would refuse.
  const { default: readWorkbook } = await import("read-excel-file/universal-single-thread");
  try {
    const sheets = await readWorkbook(await file.arrayBuffer());
    return sheets.map(({ sheet, data }) => ({ name: nameOf(sheet, sheets.length === 1, file.name), rows: data }));
  } catch (error) {
    throw new FileProblem(`This file couldn’t be opened. It may be damaged, or locked with a password. ${SAVE_AS}`, { cause: error });
  }
}

/** "Sheet1" says nothing about the times in it, but the file may be called "Iqamah 2027". */
function nameOf(sheet: string, alone: boolean, file: string): string {
  if (!/^sheet ?\d*$/i.test(sheet)) return sheet;
  return alone ? file : `${file}, ${sheet}`;
}

/** Excel saves "Unicode Text" as UTF-16 and, on many computers, plain CSV as Windows-1252. */
function decode(bytes: ArrayBuffer): string {
  const [a, b] = new Uint8Array(bytes);
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/* ---------- downloading ---------- */

type Heading = "date" | "hijri" | Field;

/** The mosque's own three sheets, with its own headings, so that the download can be edited and imported again. */
const LAYOUT: { sheet: string; headings: Heading[]; jumuah: string; jamaat: string }[] = [
  { sheet: "Athan with overwrite", headings: ["date", ...BEGINS, ...JAMAAT, "jumuah"], jumuah: "jumuah jamaat", jamaat: " jamaat" },
  { sheet: "Athan without overwrite", headings: ["date", ...BEGINS, "jumuah", "hijri", ...JAMAAT], jumuah: "jumuah", jamaat: " jamaat" },
  // On this sheet the plain names are the jamaat times.
  { sheet: "Iqamah", headings: ["date", ...JAMAAT, "jumuah", "hijri"], jumuah: "jumuah", jamaat: "" },
];

/** The sheets as write-excel-file takes them. */
export function workbook(rows: readonly DayRow[]) {
  return LAYOUT.map(({ sheet, headings, jumuah, jamaat }) => ({
    sheet,
    stickyRowsCount: 1,
    columns: headings.map((h) => ({ width: h === "hijri" ? 32 : 15 })),
    data: [
      headings.map((h) => ({ value: h === "jumuah" ? jumuah : h.replace("_jamaat", jamaat), fontWeight: "bold" as const })),
      ...rows.map((row) => headings.map((h) => {
        const value = write(row, h);
        // Marked as text, so that Excel leaves an edited date or time as it was typed.
        return value === null ? null : { value, format: "@" };
      })),
    ],
  }));
}

function write(row: DayRow, heading: Heading): string | null {
  if (heading === "date") return formatDay(toMs(row.date), { day: "2-digit", month: "2-digit", year: "numeric" });
  if (heading === "hijri") return `${formatDay(toMs(row.date), { weekday: "long" })} ${hijriText(toMs(row.date), 0)}`;
  const minutes = row[heading];
  return minutes == null ? null : time24(minutes);
}

/** Downloads the timetable as an Excel file. With no rows it is a blank one to fill in. */
export async function saveWorkbook(rows: DayRow[], fileName: string): Promise<void> {
  const { default: writeWorkbook } = await import("write-excel-file/browser");
  await writeWorkbook(workbook(rows), { worker: false }).toFile(fileName);
}
