import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { paper } from "../../src/client/paper.ts";
import { plan } from "../../src/shared/check.ts";
import { COLUMNS, Timetable } from "../../src/shared/day.ts";
import { isNew, monthBody } from "../../src/shared/month.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { DEFAULT_SITE, type Site } from "../../src/shared/site.ts";
import { DAY_MS, formatDay, isFriday, pack, time12, toDate, toMs, type DayRow } from "../../src/shared/times.ts";

const rows = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches).rows;
const timetable = (days: DayRow[]): Timetable => new Timetable({ days: days.map(pack) });
const table = timetable(rows);
const MONTHS = ["2026-12", ...Array.from({ length: 12 }, (_, m) => `2027-${String(m + 1).padStart(2, "0")}`)];

const sheet = (month: string, on = table, site: Partial<Site> = {}): string => paper(on, toMs(month + "-01"), { ...DEFAULT_SITE, ...site }, "uwaisfoundation.com");
const plain = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const part = (html: string, from: string, to: string): string => plain(html.split(from)[1]!.split(to)[0]!);
/** Without the days of which the date is given. */
const without = (...dates: string[]): Timetable => timetable(rows.filter((r) => !dates.includes(r.date)));
/** Where each lane of a row starts and ends, such as "se" for a time of one day, for the sheet and for the page. */
const lanes = (row: string, lane: RegExp): string[] => [...row.matchAll(lane)].map(([, start, end]) => (start ? "s" : "") + (end ? "e" : ""));
const sheetLanes = (html: string): string[][] => bodyRows(html).filter((row) => !row.includes('class="p-clocks"')).map((row) => lanes(row, /<i class="p-l( p-s)?( p-e)?">/g));
/** From the month's own table. The list of new times above it is one too. */
const pageLanes = (month: string, on = table): string[][] => bodyRows(monthBody(on, toMs(month + "-01"), 0, 0).split('id="mt"')[1]!).map((row) => lanes(row, /<i class="lane( s)?( e)?">/g));
const notes = (html: string): string => part(html, '<div class="p-foot">', "</div>");
const picture = (html: string): string => part(html, "</defs>", "</svg>");
const bodyRows = (html: string): string[] => html.split("<tbody>")[1]!.split("</tbody>")[0]!.split("</tr>").filter(Boolean);
/** The heights of the sheet's parts, in millimetres. */
const height = (html: string, name: string): number => Number(html.match(new RegExp(`${name}:([\\d.]+)mm`))![1]);

describe("the sheet of a month", () => {
  test("has every time of every day, and marks the new ones", () => {
    let days = 0;
    for (const month of MONTHS) {
      const written = bodyRows(sheet(month)).filter((row) => !row.includes('class="p-clocks"'));
      const expected = [];
      for (let ms = toMs(month + "-01"); toDate(ms).startsWith(month); ms += DAY_MS) if (table.day(ms).known) expected.push(table.day(ms));
      expect(written, month).toHaveLength(expected.length);
      expected.forEach((day, n) => {
        const cells = written[n]!.split("</td>").map(plain), times = [...cells.slice(2).join(" ").matchAll(/\d+:\d\d/g)].map(([t]) => t);
        expect(cells[0], month).toBe(`${formatDay(day.ms, { weekday: "short" })} ${new Date(day.ms).getUTCDate()}`);
        expect(times, toDate(day.ms)).toEqual(COLUMNS.flatMap((i) => [day.begins[i], ...(i === 1 ? [] : [day.jamaat[i]])]).map((m) => time12(m!)));
        const fresh = [...written[n]!.matchAll(/class="p-j p-new".*?<span>([\d:]+)/g)].map((m) => m[1]);
        expect(fresh, toDate(day.ms)).toEqual(COLUMNS.filter((i) => isNew(table, day, i)).map((i) => time12(day.jamaat[i]!)));
        expect(written[n]!.includes("Jumu’ah"), toDate(day.ms)).toBe(isFriday(day.ms));
        days++;
      });
    }
    expect(days).toBe(375);
  });

  test("names its columns, and has the Hijri day as the office set it", () => {
    expect(part(sheet("2027-01"), "<thead>", "</thead>")).toBe("Fajr Sunrise Dhuhr Asr Maghrib Isha" + " Begins Jama’ah".repeat(5));
    const hijri = (site: Partial<Site>): string[] => bodyRows(sheet("2027-02", table, site)).slice(6, 9).map((row) => plain(row.split("</td>")[1]!));
    expect(hijri({})).toEqual(["30", "1 Ramadan", "2"]);
    expect(hijri({ hijriShift: -1 })).toEqual(["29", "30", "1 Ramadan"]);
  });

  test("says what it is about, in words that are true", () => {
    const january = sheet("2027-01");
    expect(part(january, '<p class="p-month">', "</p>")).toBe("January 2027");
    expect(part(january, '<p class="p-hijri">', "</p>")).toBe("Rajab and Shaban 1448");
    expect(notes(january)).toBe("2:45 A new Jama’ah time starts on this day Jumu’ah is at 12:45 every Friday Maghrib Jama’ah is 5 minutes after Maghrib begins uwaisfoundation.com");
    expect(picture(january)).toContain("The days grow by 1 hour 24 minutes this month");
    expect(picture(sheet("2027-06"))).toContain("The longest day is 17 hours 27 minutes");
    expect(picture(sheet("2027-12"))).toContain("The shortest day is 7 hours 15 minutes");
    // Of December 2026 there are only ten days, without a new time.
    expect(picture(sheet("2026-12"))).toContain("The days grow by 6 minutes from 22 to 31 Dec");
    expect(notes(sheet("2026-12"))).toBe("Jumu’ah is at 12:45 on Friday Maghrib Jama’ah is 5 minutes after Maghrib begins uwaisfoundation.com");
  });

  test("tells when the clocks change", () => {
    const at = (month: string): number => bodyRows(sheet(month)).findIndex((row) => row.includes("The clocks go"));
    expect(MONTHS.filter((month) => at(month) >= 0)).toEqual(["2027-03", "2027-10"]);
    // Between the 27th and the 28th, and between the 30th and the 31st.
    expect([at("2027-03"), at("2027-10")]).toEqual([27, 30]);
    expect(sheet("2027-03")).toContain("The clocks go forward 1 hour overnight");
    expect(sheet("2027-10")).toContain("The clocks go back 1 hour overnight");
    expect(picture(sheet("2027-03"))).toContain("until the 27th");
    expect(picture(sheet("2027-10"))).toContain("on the 31st");
  });

  test("still tells it when the day of the change is missing", () => {
    const march = sheet("2027-03", without("2027-03-28")), line = bodyRows(march).filter((row) => row.includes("The clocks go"));
    expect(line.map(plain)).toEqual(["The clocks go forward 1 hour"]);
    expect(bodyRows(march).indexOf(line[0]!)).toBe(27);
    expect(picture(march)).toContain("until the 27th");
    expect(picture(sheet("2027-03", without("2027-03-24", "2027-03-25", "2027-03-26", "2027-03-27", "2027-03-28")))).toContain("until the 23rd");
    // Every lane ends before the gap.
    expect(sheetLanes(march)[26]).toEqual(["e", "e", "e", "e", "e"]);
    expect(sheet("2027-10", without("2027-10-31"))).not.toContain("The clocks go");
  });

  test("breaks its lanes where the page does, and where the clocks change", () => {
    const different = MONTHS.flatMap((month) => {
      const page = pageLanes(month), first = month === "2026-12" ? 22 : 1;
      return sheetLanes(sheet(month)).flatMap((row, n) => (String(row) === String(page[n]) ? [] : [`${month}-${first + n}`]));
    });
    expect(different).toEqual(["2027-03-27", "2027-03-28", "2027-10-30", "2027-10-31"]);
    expect(sheetLanes(sheet("2027-10")).slice(29)).toEqual([["e", "e", "e", "e", "e"], ["se", "se", "se", "se", "se"]]);
    // Nobody knows the times of a day that is missing.
    const gap = without("2027-01-12", "2027-01-13");
    expect(sheetLanes(sheet("2027-01", gap)).slice(10, 12)).toEqual([["e", "e", "e", "e", "e"], ["s", "s", "s", "s", "s"]]);
    expect(sheetLanes(sheet("2027-01", gap))).toEqual(pageLanes("2027-01", gap));
    // Nor is there a lane where only one time is missing.
    const hole = timetable(rows.map((r) => (r.date === "2027-01-05" ? { ...r, asr_jamaat: null } : r)));
    expect(sheetLanes(sheet("2027-01", hole)).slice(3, 6)).toEqual([["", "", "e", "", ""], ["", "", "", ""], ["", "", "s", "", ""]]);
    expect(sheetLanes(sheet("2027-01", hole))).toEqual(pageLanes("2027-01", hole));
  });

  test("leaves out what isn’t known, and says so", () => {
    const some = notes(sheet("2027-01", timetable(rows.map((r) => (r.date === "2027-01-20" ? { ...r, isha_jamaat: null } : r)))));
    expect(some).toContain("Some Jama’ah times haven’t been added yet");
    const none = sheet("2027-01", timetable(rows.map((r) => ({ ...r, fajr_jamaat: null, dhuhr_jamaat: null, asr_jamaat: null, maghrib_jamaat: null, isha_jamaat: null, jumuah: null }))));
    expect(notes(none)).toBe("The Jama’ah times haven’t been added yet uwaisfoundation.com");
    expect(none).not.toMatch(/null|NaN|undefined|Infinity/);
    expect(sheet("2028-06")).toBe("");
    expect(sheet("2027-01", timetable([]))).toBe("");
  });

  test("names a Jumu’ah time only when every Friday has the same, and says when it is new", () => {
    const moved = rows.map((r) => (isFriday(toMs(r.date)) ? { ...r, jumuah: r.date < "2027-01-15" ? 780 : 795 } : r));
    expect(notes(sheet("2027-01", timetable(moved)))).not.toContain("Jumu’ah is at");
    expect(notes(sheet("2027-02", timetable(moved)))).toContain("Jumu’ah is at 1:15 every Friday");
    const none = rows.map((r) => (r.date === "2027-01-15" ? { ...r, jumuah: null } : r));
    expect(notes(sheet("2027-01", timetable(none)))).not.toContain("Jumu’ah is");
    // The Dhuhr before it has had this time since the clocks changed, so its gold patch needs a word.
    expect(MONTHS.filter((month) => notes(sheet(month)).includes("Jumu’ah is now at"))).toEqual(["2027-04", "2027-11"]);
  });

  test("gives the rows the same room with an address on it, and a short month a larger picture", () => {
    const contact = { address: "12 Example Road, Example Town, Leicester LE5 0AA", phone: "0116 496 0000", email: "office@example.org" };
    for (const month of MONTHS) {
      for (const html of [sheet(month), sheet(month, table, contact)]) {
        expect(height(html, "--row"), month).toBeGreaterThan(5.2);
        expect(height(html, "height"), month).toBeGreaterThanOrEqual(60);
        expect(html).not.toMatch(/null|NaN|undefined|Infinity/);
      }
    }
    expect(notes(sheet("2027-01", table, contact))).toContain("12 Example Road, Example Town, Leicester LE5 0AA 0116 496 0000 office@example.org uwaisfoundation.com");
    expect(height(sheet("2026-12"), "height")).toBeGreaterThan(100);
    expect(sheet("2027-01", table, { name: "A & B <i>", address: "<b>" })).toContain("A &amp; B &lt;i&gt;");
  });

  test("takes the paper’s margins away only when there is a sheet", () => {
    expect(sheet("2027-01")).toMatch(/^<style>@page\{size:A4 portrait;margin:0\}<\/style>/);
    expect(sheet("2028-06")).toBe("");
  });
});
