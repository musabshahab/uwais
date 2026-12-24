import { describe, expect, test } from "vitest";
import december from "../../seed/2026-12.csv?raw";
import year from "../../seed/2027.csv?raw";
import { plan } from "../../src/shared/check.ts";
import { COLUMNS, Timetable } from "../../src/shared/day.ts";
import { isNew, monthBody, monthHead, monthLinks, monthLook, pickMonth } from "../../src/shared/month.ts";
import { mergeSheets, readCsv, readSheet } from "../../src/shared/sheet.ts";
import { DAY_MS, isFriday, pack, time12, toDate, toMs, type DayRow } from "../../src/shared/times.ts";

const rows = plan(new Map(), mergeSheets([december, year].map((csv) => readSheet({ name: "Seed", rows: readCsv(csv) }))).patches).rows;
const timetable = (days: DayRow[]): Timetable => new Timetable({ days: days.map(pack) });
const table = timetable(rows);
const changed = (date: string, change: Partial<DayRow>): DayRow[] => rows.map((r) => (r.date === date ? { ...r, ...change } : r));

const body = (month: string, on = table, today = "2026-12-22"): string => monthBody(on, toMs(month + "-01"), toMs(today), 0);
const plain = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
/** What the page says above the table. */
const news = (month: string, on = table): string => plain(body(month, on).split('<p class="mkey">')[0]!);

/** The folding list of new times: the prayers on top, and for every day its date and what stands under them. A time that isn’t gold is in brackets. */
function listed(month: string, on = table): { names: string[]; lines: { date: string; cells: string[] }[] } {
  const [head = "", ...lines] = body(month, on).match(/<details.*?<\/details>/s)?.[0].match(/<tr>.*?<\/tr>/gs) ?? [];
  const cells = (html: string): string[] => (html.match(/<t[hd].*?<\/t[hd]>/gs) ?? []).map((cell) => (/^<td.*\d/.test(cell) && !cell.includes("pill") ? `(${plain(cell)})` : plain(cell)));
  return { names: cells(head).slice(1), lines: lines.map(cells).map(([date, ...times]) => ({ date: date!.slice(-2).trim().padStart(2, "0"), cells: times.map((t) => (t === "no change" ? "" : t)) })) };
}

/** The new times of a month, as "15 Asr 2:45". */
function fresh(month: string, on = table): string[] {
  const out = [];
  for (let ms = toMs(month + "-01"); toDate(ms).startsWith(month); ms += DAY_MS) {
    const day = on.day(ms);
    for (const i of COLUMNS) if (isNew(on, day, i)) out.push(`${toDate(ms).slice(8)} ${day.names[i]} ${time12(day.jamaat[i]!)}`);
  }
  return out;
}

describe("new Jama’ah times", () => {
  test("are the days on which a time starts", () => {
    expect(fresh("2027-01")).toEqual(["15 Asr 2:45", "29 Asr 3:00"]);
    expect(fresh("2027-03").slice(-4)).toEqual(["28 Fajr 5:45", "28 Dhuhr 1:30", "28 Asr 5:45", "28 Isha 9:15"]);
  });

  test("never include Maghrib, which moves with the sun", () => {
    const all = Array.from({ length: 12 }, (_, m) => fresh(`2027-${String(m + 1).padStart(2, "0")}`)).flat();
    expect(all.length).toBeGreaterThan(30);
    expect(all.filter((t) => t.includes("Maghrib"))).toEqual([]);
  });

  test("include Fajr on the first day of Ramadan and the day after it, but not as it moves with the sun in between", () => {
    const ramadan = (r: DayRow): boolean => r.date >= "2027-02-08" && r.date <= "2027-03-08";
    const moving = rows.map((r) => (ramadan(r) ? { ...r, fajr_jamaat: r.fajr + 20 } : r)), days = [...fresh("2027-02", timetable(moving)).map((t) => `02-${t}`), ...fresh("2027-03", timetable(moving)).map((t) => `03-${t}`)];
    expect(days.filter((t) => t.includes("Fajr") && t >= "02-08" && t <= "03-10")).toEqual(["02-08 Fajr 6:26", "03-09 Fajr 5:45"]);
    // Also across a day that is missing.
    expect(fresh("2027-02", timetable(moving.filter((r) => r.date !== "2027-02-14"))).filter((t) => t >= "09" && t.includes("Fajr"))).toEqual([]);
    // Five minutes more on one day is a new time, and so is going back.
    const late = moving.map((r) => (r.date === "2027-02-17" ? { ...r, fajr_jamaat: r.fajr + 25 } : r));
    expect(fresh("2027-02", timetable(late)).filter((t) => t >= "09" && t.includes("Fajr"))).toEqual(["17 Fajr 6:13", "18 Fajr 6:05"]);
  });

  test("include the day on which Fajr starts to move with the sun, when it still had its old time on the first day of Ramadan", () => {
    // Fajr begins at 6:29 on 25 January, so 31 minutes later is 7:00 as before.
    const days = timetable(rows.map((r) => ({ ...r, fajr_jamaat: r.date < "2027-01-25" ? 420 : r.fajr + 31 })));
    expect(days.day(toMs("2027-01-25")).jamaat[0]).toBe(420);
    expect([...fresh("2027-01", days), ...fresh("2027-02", days)].filter((t) => t.includes("Fajr"))).toEqual(["26 Fajr 6:59"]);
  });

  test("include a time that moves with the clocks, even when its prayer begins as much later", () => {
    const always = timetable(rows.map((r) => ({ ...r, fajr_jamaat: r.fajr + 20, isha_jamaat: r.isha + 30 }))), months = Array.from({ length: 12 }, (_, m) => `2027-${String(m + 1).padStart(2, "0")}`);
    // Fajr begins 57 minutes later that day and 58 earlier, and Isha 62 minutes.
    for (const name of ["Fajr", "Isha"]) expect(months.flatMap((month) => fresh(month, always).filter((t) => t.includes(name)).map((t) => `${month}-${t.slice(0, 2)}`)), name).toEqual(["2027-03-28", "2027-10-31"]);
  });

  test("compare Jumu’ah with the last Jumu’ah, so that it is announced after the clocks change", () => {
    expect(fresh("2027-04")[0]).toBe("02 Fajr 5:30");
    expect(fresh("2027-04")).toContain("02 Jumu’ah 1:30");
    expect(fresh("2027-10").filter((t) => /Dhuhr|Jumu/.test(t))).toEqual(["31 Dhuhr 12:45"]);
    expect(fresh("2027-11").filter((t) => /Dhuhr|Jumu/.test(t))).toEqual(["05 Jumu’ah 12:45"]);
  });

  test("don’t include a Jumu’ah with its own time every week, or the day after it", () => {
    const own = (from: string): DayRow[] => rows.map((r) => (isFriday(toMs(r.date)) ? { ...r, jumuah: r.date < from ? 13 * 60 : 13 * 60 + 15 } : r));
    expect(fresh("2027-01", timetable(own("2028-01-01")))).toEqual(fresh("2027-01"));
    expect(fresh("2027-01", timetable(own("2027-01-15")))).toEqual(["15 Jumu’ah 1:15", ...fresh("2027-01")]);
    // Nor where the timetable starts, or after a Friday without a Jumu’ah time.
    expect(fresh("2026-12", timetable(own("2028-01-01")))).toEqual([]);
    const without = own("2028-01-01").map((r) => (r.date === "2027-01-15" ? { ...r, jumuah: null } : r));
    expect(fresh("2027-01", timetable(without))).toEqual(fresh("2027-01"));
    expect(fresh("2027-01", timetable(own("2028-01-01").filter((r) => r.date >= "2027-01-01")))).toEqual(fresh("2027-01"));
  });

  test("name Dhuhr and Jumu’ah each on the day it moves", () => {
    const later = rows.map((r) => (r.date >= "2027-02-12" && r.date < "2027-03-01" ? { ...r, dhuhr_jamaat: 13 * 60, jumuah: isFriday(toMs(r.date)) ? 13 * 60 + 30 : null } : r));
    expect(fresh("2027-02", timetable(later)).filter((t) => /Dhuhr|Jumu/.test(t))).toEqual(["12 Jumu’ah 1:30", "13 Dhuhr 1:00"]);
  });

  test("are found after days that are missing or empty", () => {
    expect(fresh("2026-12")).toEqual([]);
    expect(fresh("2027-01", timetable(rows.filter((r) => r.date !== "2027-01-14")))).toEqual(fresh("2027-01"));
    expect(fresh("2027-01", timetable(changed("2027-01-15", { asr_jamaat: null })))).toEqual(["16 Asr 2:45", "29 Asr 3:00"]);
    // But not after so long that nobody would call it new.
    expect(fresh("2027-01", timetable(rows.filter((r) => r.date < "2027-01-02" || r.date > "2027-01-21")))).toEqual(["29 Asr 3:00"]);
  });
});

describe("the month", () => {
  test("starts with its new times, or with the next ones when it has none", () => {
    expect(news("2027-01")).toBe("New Jama’ah times on 2 days Date Asr Fri 15 2:45 Fri 29 3:00");
    expect(news("2027-12")).toBe("New Jama’ah times on 1 day Date Fajr Fri 3 7:00");
    expect(news("2026-12")).toBe("No Jama’ah changes this month Next: Fri 15 Jan Asr 2:45");
    expect(news("2026-12", timetable(rows.filter((r) => r.date < "2027-01-15")))).toBe("No Jama’ah changes this month");
  });

  test("lists the new times of every month in columns, without a column for a prayer that keeps its time", () => {
    for (const month of ["2026-12", ...Array.from({ length: 12 }, (_, m) => `2027-${String(m + 1).padStart(2, "0")}`)]) {
      const { names, lines } = listed(month);
      expect(lines.flatMap(({ date, cells }) => cells.flatMap((time, n) => (time && !time.startsWith("(") ? [`${date} ${names[n]} ${time}`] : []))), month).toEqual(fresh(month));
      for (const n of names.keys()) expect(lines.some(({ cells }) => cells[n]), `${names[n]} in ${month}`).toBe(true);
    }
    expect(listed("2027-04").names).toEqual(["Fajr", "Jumu’ah", "Asr", "Isha"]);
    expect(listed("2027-10").names).toEqual(["Fajr", "Dhuhr", "Asr", "Isha"]);
    expect(listed("2027-08").names).toEqual(["Fajr", "Asr", "Isha"]);
  });

  test("says under a time that it is Jumu’ah’s when Dhuhr gets a new one in the same month", () => {
    const later = rows.map((r) => (r.date >= "2027-02-12" && r.date < "2027-03-01" ? { ...r, dhuhr_jamaat: 13 * 60, jumuah: isFriday(toMs(r.date)) ? 13 * 60 + 30 : null } : r));
    const { names, lines } = listed("2027-02", timetable(later));
    expect(names).toEqual(["Fajr", "Dhuhr", "Asr"]);
    expect(lines.map(({ date, cells }) => `${date} ${cells[1]}`).filter((line) => /:/.test(line))).toEqual(["12 1:30 Jumu’ah", "13 1:00"]);
  });

  test("doesn’t say in the list that Fajr keeps its time on a day of Ramadan, and doesn’t call it new", () => {
    const days = rows.map((r) => (r.date >= "2027-02-08" && r.date <= "2027-03-08" ? { ...r, fajr_jamaat: r.fajr + 20 } : r)), more = (r: DayRow, change: Partial<DayRow>): DayRow => (r.date >= "2027-02-12" ? { ...r, ...change } : r);
    const cells = (on: DayRow[]): string[] => /<tr><th scope="row"><span class="wd">Fri<\/span> <b>12<.*?<\/tr>/s.exec(body("2027-02", timetable(on)))![0].match(/<td.*?<\/td>/g)!;
    const later = days.map((r) => more(r, { isha_jamaat: r.isha_jamaat! + 5 }));
    // Fajr moves along to 6:18, and Isha has a new time.
    expect(cells(later)[0]).toBe('<td><i class="vh">not new, </i>6:18</td>');
    expect(cells(later).join("")).toContain('<i class="pill">');
    // Without a time there is nothing to say.
    expect(cells(later.map((r) => (r.date === "2027-02-12" ? { ...r, fajr_jamaat: null } : r)))[0]).toBe("<td></td>");
  });

  test("doesn’t say that nothing changes when Jama’ah times are missing", () => {
    const none = { fajr_jamaat: null, dhuhr_jamaat: null, asr_jamaat: null, maghrib_jamaat: null, isha_jamaat: null, jumuah: null };
    const html = body("2027-02", timetable(rows.map((r) => (r.date < "2027-02-01" ? r : { ...r, ...none }))));
    expect(plain(html)).toMatch(/^The Jama’ah times for this month haven’t been added yet Top/);
    expect(html).not.toContain('class="lane');
    expect(news("2026-12", timetable(changed("2026-12-28", { isha_jamaat: null })))).toBe("Some Jama’ah times for this month haven’t been added yet Next: Fri 15 Jan Asr 2:45");
  });

  test("shows every time of every day as it was entered", () => {
    const shown = ["2026-12", ...Array.from({ length: 12 }, (_, m) => `2027-${String(m + 1).padStart(2, "0")}`)].flatMap((month) => body(month).match(/<tr class="day-row.*/g)!);
    const times = (html: string): string[] => plain(html.slice(html.indexOf("</td>"))).match(/\d+:\d\d/g)!;
    expect(shown.map(times)).toEqual(rows.map((r) => [
      r.fajr, r.fajr_jamaat, r.sunrise, r.dhuhr, r.jumuah ?? r.dhuhr_jamaat, r.asr, r.asr_jamaat, r.maghrib, r.maghrib_jamaat, r.isha, r.isha_jamaat,
    ].map((t) => time12(t!))));
    expect(shown).toHaveLength(375);
  });

  test("marks a new time only with gold, on lanes that run straight down the month", () => {
    for (const month of ["2026-12", "2027-01", "2027-03", "2027-10"]) {
      const days = body(month).match(/<tr class="day-row.*/g)!, count = (html: string, what: RegExp): number => html.match(what)?.length ?? 0;
      expect(count(days[0]!, /class="lane s"/g), month).toBe(5);
      expect(count(days[days.length - 1]!, /class="lane e"/g), month).toBe(5);
      expect(count(days.slice(1, -1).join(""), /class="lane"/g), month).toBe((days.length - 2) * 5);
      expect(count(days.join(""), /class="ja new"/g), month).toBe(fresh(month).length);
    }
  });

  test("breaks every lane where days are missing", () => {
    const html = body("2027-01", timetable(rows.filter((r) => r.date !== "2027-01-05")));
    expect(html.match(/class="day-row/g)).toHaveLength(30);
    expect(html.match(/class="lane s"/g)).toHaveLength(5 + 5);
  });

  test("shows a day without a Jama’ah time as empty, and not as a time", () => {
    const html = body("2027-01", timetable(changed("2027-01-05", { asr_jamaat: null })));
    expect(html.match(/class="ja/g)).toHaveLength(31 * 5 - 1);
    // The lane stops before it and starts again after it.
    expect(html.match(/class="lane/g)).toHaveLength(31 * 5 - 1);
    expect(html.match(/class="lane s"/g)).toHaveLength(5 + 1);
    expect(html.match(/class="lane e"/g)).toHaveLength(5 + 1);
    expect(html).not.toMatch(/NaN|null|undefined/);
  });

  test("marks today and the Fridays", () => {
    const html = body("2027-01", table, "2027-01-15"), today = /<tr class="day-row now fr" id="today-row" aria-current="date">.*/.exec(html)![0];
    expect(plain(today)).toMatch(/^Fri 15 Today Today 7 Shaban begins 6:41 Jama’ah 7:00 8:19 begins 12:20 12:45 Jumu’ah /);
    expect(today).toContain('href="/"');
    expect(html.match(/Jumu’ah/g)).toHaveLength(5);
    expect(html.match(/class="day-row past|class="day-row fr past/g)).toHaveLength(14);
  });

  test("says how long after the Athan Maghrib Jama’ah is, only while that is true of every day", () => {
    expect(body("2027-01")).toContain("Maghrib Jama’ah is 5 minutes after Maghrib begins.");
    expect(body("2027-01", timetable(changed("2027-01-05", { maghrib_jamaat: 16 * 60 + 10 })))).not.toContain("minutes after Maghrib");
  });

  test("without times says so", () => {
    expect(plain(body("2028-01"))).toBe("There are no times for this month yet.");
    expect(plain(body("2027-01", timetable([])))).toBe("There are no times for this month yet.");
    expect(monthLinks(timetable([]), toMs("2027-01-01"), toMs("2027-01-01"), null)).toBe("");
  });

  test.each([
    ["2026-12", "December 2026", "Rajab 1448"],
    ["2027-01", "January 2027", "Rajab and Shaban 1448"],
    ["2027-06", "June 2027", "Dhul Hijjah 1448 and Muharram 1449"],
  ])("%s is called %s, %s", (month, title, note) => {
    expect(monthHead(table, toMs(month + "-01"), 0)).toEqual({ title, note });
  });

  test("links to every month of the timetable", () => {
    const links = monthLinks(table, toMs("2027-03-01"), toMs("2027-03-05"), null);
    expect(plain(links)).toBe("Dec 2026 Jan 2027 Feb Mar Apr May Jun Jul Aug Sept Oct Nov Dec");
    expect(links.match(/aria-current/g)).toHaveLength(1);
    expect(links).toContain('<a href="/timetable?month=2027-03" data-month="2027-03" aria-current="true">Mar</a>');
  });

  test("next year opens on 1 December", () => {
    const before = toMs("2026-11-30"), december = toMs("2026-12-01"), long = timetable([{ ...rows[0]!, date: "2026-11-01" }, ...rows]);
    expect(plain(monthLinks(long, before, before, null))).toBe("Nov 2026 Dec");
    expect(plain(monthLinks(long, december, december, null))).toBe("Nov 2026 Dec Jan 2027 Feb Mar Apr May Jun Jul Aug Sept Oct Nov Dec");
    expect([before, december].map((today) => pickMonth(long, "2027-02", today))).toEqual([toMs("2026-12-01"), toMs("2027-02-01")]);
    // What comes next is known all the same, so nobody is caught out by the first Friday of January.
    expect(plain(body("2026-12", long, "2026-11-30"))).toContain("Next: Fri 15 Jan Asr 2:45");
  });
});

test("the page is light from sunrise until Maghrib", () => {
  const day = table.day(toMs("2027-01-15")), sunrise = day.begins[1]!, maghrib = day.begins[4]!;
  expect([0, sunrise - 1, sunrise, maghrib - 1, maghrib, 1439].map((m) => monthLook(day, m))).toEqual(["night", "night", "day", "day", "night", "night"]);
});
