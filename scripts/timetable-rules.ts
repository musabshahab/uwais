/**
 * The mosque's rules for its Jama’ah times, for any year. The beginnings come from a year that exists already.
 *
 * Jama’ah times are quarters of an hour that hold for a whole week, from a Friday, and also start again on the two Sundays
 * on which the clocks change. Only Maghrib moves daily, and Fajr in Ramadan, so Fajr also starts again on the day after it.
 * Every Jama’ah is at least 5 minutes after its prayer begins.
 */

import { hijri } from "../src/shared/hijri.ts";
import { BEGINS, DAY_MS, isFriday, toDate, toMs, ukOffset, type Begin, type DayRow, type Minutes } from "../src/shared/times.ts";

const at = (h: number, m = 0): Minutes => h * 60 + m;
const QUARTER = 15;
const down = (m: Minutes): Minutes => Math.floor(m / QUARTER) * QUARTER, up = (m: Minutes): Minutes => Math.ceil(m / QUARTER) * QUARTER;
const least = (days: Day[], f: Begin): Minutes => Math.min(...days.map((d) => d[f])), most = (days: Day[], f: Begin): Minutes => Math.max(...days.map((d) => d[f]));

/** The least time between the beginning of a prayer and its Jama’ah. */
const GAP = 5;
const FAJR = { latest: at(7), earliest: at(3), beforeSunrise: 45, autumn: at(6), autumnGap: 15, ramadan: 20 };
const DHUHR = { winter: at(12, 45), summer: at(13, 30) };
const MAGHRIB = { wait: 5, ramadan: 10 };
const ISHA = { earliest: at(19, 45) };

type Day = { ms: number; ramadan: boolean } & Record<Begin, Minutes>;

/** Every day of `year` with its beginnings, which are those of the same date in `from`, moved to this year's clock changes. */
function beginnings(year: number, from: ReadonlyMap<string, DayRow>): Day[] {
  const offset = (ms: number): number => ukOffset(ms + DAY_MS / 2);
  // By the date alone, and as the sun has it: without summer time.
  const known = new Map([...from.values()].map((r) => [r.date.slice(5), BEGINS.map((f) => r[f] - offset(toMs(r.date)))]));
  const before = known.get("02-28"), after = known.get("03-01");
  if (!known.has("02-29") && before && after) known.set("02-29", before.map((m, i) => Math.round((m + after[i]!) / 2)));

  const out: Day[] = [];
  for (let ms = toMs(`${year}-01-01`); ms < toMs(`${year + 1}-01-01`); ms += DAY_MS) {
    const times = known.get(toDate(ms).slice(5));
    if (!times) throw new Error(`There are no beginning times for ${toDate(ms).slice(5)}`);
    const day = { ms, ramadan: hijri(ms).month === "Ramadan" } as Day;
    BEGINS.forEach((f, i) => (day[f] = times[i]! + offset(ms)));
    out.push(day);
  }
  return out;
}

/** The Sunday on which the clocks change in this month. */
export function clockChange(year: number, month: "03" | "10"): number {
  const last = toMs(`${year}-${month}-31`);
  return last - new Date(last).getUTCDay() * DAY_MS;
}

export function makeYear(year: number, from: ReadonlyMap<string, DayRow>): DayRow[] {
  const days = beginnings(year, from), spring = clockChange(year, "03"), autumn = clockChange(year, "10");
  /** The stretches in which a time can't change. */
  const weeks = (starts: (day: Day, i: number) => boolean = () => false): Day[][] => {
    const out: Day[][] = [];
    days.forEach((day, i) => (i === 0 || isFriday(day.ms) || day.ms === spring || day.ms === autumn || starts(day, i) ? out.push([day]) : out.at(-1)!.push(day)));
    return out;
  };

  const fajr = fajrTimes(days, weeks((day, i) => day.ramadan !== days[i - 1]!.ramadan)), asr = asrTimes(weeks(), spring, autumn), isha = new Map<number, Minutes>();
  // As close to the beginning as a quarter of an hour can be, all week.
  for (const week of weeks()) for (const day of week) isha.set(day.ms, Math.max(ISHA.earliest, up(most(week, "isha") + GAP)));

  return days.map((day) => {
    const { ms, ramadan, ...begins } = day, dhuhr = ms >= spring && ms < autumn ? DHUHR.summer : DHUHR.winter;
    const row: DayRow = {
      date: toDate(ms), ...begins,
      fajr_jamaat: fajr.get(ms)!, dhuhr_jamaat: dhuhr, asr_jamaat: asr.get(ms)!,
      maghrib_jamaat: day.maghrib + (ramadan ? MAGHRIB.ramadan : MAGHRIB.wait), isha_jamaat: isha.get(ms)!, jumuah: isFriday(ms) ? dhuhr : null,
    };
    check(row);
    return row;
  });
}

function fajrTimes(days: Day[], weeks: Day[][]): Map<number, Minutes> {
  const earliest = least(days, "sunrise"), turn = days.find((d) => d.sunrise === earliest)!.ms, out = new Map<number, Minutes>();
  let time = FAJR.latest, towards: "summer" | "earliest" | "later" | "winter" = "summer";
  for (const week of weeks) {
    if (week[0]!.ramadan) {
      for (const day of week) out.set(day.ms, day.fajr + FAJR.ramadan);
      continue;
    }
    const bySunrise = down(least(week, "sunrise") - FAJR.beforeSunrise);
    if (towards === "summer") {
      if (week[0]!.ms <= turn) time = Math.min(FAJR.latest, bySunrise);
      else towards = "earliest";
    }
    // Sunrise has stopped getting earlier, and Fajr still goes on to 3:00, a quarter of an hour every Friday.
    if (towards === "earliest" && time > FAJR.earliest) time = Math.max(FAJR.earliest, time - QUARTER);
    else if (towards !== "summer") {
      // As late as sunrise allows, up to 6:00. That stays until it is too close to the beginning, which it then follows up to 7:00.
      const wanted = Math.min(FAJR.latest, Math.max(Math.min(FAJR.autumn, bySunrise), up(most(week, "fajr") + FAJR.autumnGap)));
      // From 3:00 it gets there by a quarter of an hour every Friday too: 3:15, 3:30 and so on.
      time = towards === "winter" ? wanted : Math.min(time + QUARTER, wanted);
      towards = time === wanted ? "winter" : "later";
    }
    for (const day of week) out.set(day.ms, time);
  }
  return out;
}

/** Asr follows a list of steps. Their Fridays are counted from the clock changes, so they are the same weeks every year. */
function asrTimes(weeks: Day[][], spring: number, autumn: number): Map<number, Minutes> {
  const steps = new Map<number, Minutes>(), step = (from: number, days: number, h: number, m = 0): void => void steps.set(from + days * DAY_MS, at(h, m));
  step(spring, -72, 14, 45);
  step(spring, -58, 15);
  // It holds at 3:00 until Maghrib is more than an hour after 4:00.
  steps.set(weeks.find((week) => least(week, "maghrib") > at(17))![0]!.ms, at(16));
  step(spring, -30, 16, 15);
  step(spring, -23, 16, 30);
  step(spring, -9, 16, 45);
  // The clocks take it a full hour further. From here on it moves every Friday.
  step(spring, 0, 17, 45);
  for (let n = 0; n < 5; n++) step(spring, 5 + 7 * n, 18, QUARTER * n);
  // On the way back it skips 5:00, when people finish work.
  [at(18, 45), at(18, 30), at(18, 15), at(18), at(17, 45), at(17, 30), at(17, 15), at(16, 45), at(16, 30), at(16, 15), at(16)].forEach((time, n) => step(autumn, -79 + 7 * n, 0, time));
  step(autumn, 0, 15);
  step(autumn, 5, 14, 45);
  step(autumn, 12, 14, 30);

  const out = new Map<number, Minutes>();
  let time = at(14, 30);
  for (const day of weeks.flat()) out.set(day.ms, (time = steps.get(day.ms) ?? time));
  return out;
}

/** What has to be true of every day, whatever the year does to the steps. */
function check(row: DayRow): void {
  const rules: [string, Minutes, Minutes, Minutes][] = [
    ["Fajr", row.fajr, row.fajr_jamaat!, row.sunrise], ["Dhuhr", row.dhuhr, row.dhuhr_jamaat!, row.asr], ["Asr", row.asr, row.asr_jamaat!, row.maghrib],
    ["Maghrib", row.maghrib, row.maghrib_jamaat!, row.isha], ["Isha", row.isha, row.isha_jamaat!, 1440],
  ];
  for (const [name, begins, jamaat, ends] of rules) {
    if (jamaat < begins + GAP || jamaat >= ends) throw new Error(`${row.date}: ${name} Jama’ah doesn’t fit between its beginning and the next prayer`);
  }
}
