/** The times of one day, and the clock arithmetic the whole site shares. */

export const TZ = "Europe/London";

/** Beginning times in the order they fall through the day. */
export const BEGINS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as const;
export const JAMAAT = ["fajr_jamaat", "dhuhr_jamaat", "asr_jamaat", "maghrib_jamaat", "isha_jamaat"] as const;
export const FIELDS = [...BEGINS, ...JAMAAT, "jumuah"] as const;

export type Begin = (typeof BEGINS)[number];
export type Field = (typeof FIELDS)[number];

/** Minutes after midnight, UK clock time. An Isha after midnight goes past 1440. */
export type Minutes = number;

export type DayRow = { date: string } & Record<Begin, Minutes> & Record<Exclude<Field, Begin>, Minutes | null>;

/** Some of a day's times. What is absent stays as it is. */
export type DayPatch = { date: string } & Partial<Record<Field, Minutes>>;

export const LABEL: Record<Field, string> = {
  fajr: "Fajr",
  sunrise: "Sunrise",
  dhuhr: "Dhuhr",
  asr: "Asr",
  maghrib: "Maghrib",
  isha: "Isha",
  fajr_jamaat: "Fajr Jama’ah",
  dhuhr_jamaat: "Dhuhr Jama’ah",
  asr_jamaat: "Asr Jama’ah",
  maghrib_jamaat: "Maghrib Jama’ah",
  isha_jamaat: "Isha Jama’ah",
  jumuah: "Jumu’ah",
};

/* ---------- days on the wire: [date, ...one entry per field] ---------- */

export type DayTuple = [string, ...(Minutes | null)[]];

export const pack = (row: DayRow): DayTuple => [row.date, ...FIELDS.map((f) => row[f])];

export function unpack(tuple: DayTuple): DayRow {
  const row: Record<string, string | number | null> = { date: tuple[0] };
  FIELDS.forEach((f, i) => (row[f] = tuple[i + 1] ?? null));
  return row as DayRow;
}

/* ---------- dates: a day is its UTC midnight, or its yyyy-mm-dd ---------- */

export const DAY_MS = 864e5;

export const toMs = (date: string): number => Date.parse(date + "T00:00:00Z");
export const toDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date: string, n: number): string => toDate(toMs(date) + n * DAY_MS);
export const isFriday = (ms: number): boolean => new Date(ms).getUTCDay() === 5;

export function isRealDate(date: string): boolean {
  const ms = toMs(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(ms) && toDate(ms) === date;
}

const formats: Record<string, Intl.DateTimeFormat> = {};
/** Formats a day. Formatters are slow to make, so each is made once. */
export function formatDay(ms: number, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  formats[key] ??= new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
  return formats[key].format(new Date(ms));
}
export const longDate = (ms: number): string => formatDay(ms, { weekday: "long", day: "numeric", month: "long" });

/* ---------- the UK clock ---------- */

let clock: Intl.DateTimeFormat | undefined;

/** What a UK clock shows at an instant: its day, and minutes after midnight with a fraction. */
export function ukClock(epoch: number): { day: number; minutes: number } {
  clock ??= new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, hour12: false,
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  });
  const p: Record<string, number> = {};
  for (const part of clock.formatToParts(new Date(epoch))) p[part.type] = Number(part.value);
  return {
    day: Date.UTC(p.year!, p.month! - 1, p.day!),
    // Some browsers write midnight as 24.
    minutes: (p.hour! % 24) * 60 + p.minute! + p.second! / 60,
  };
}

/** Minutes the UK clock is ahead of UTC at an instant: 0 in winter, 60 in summer. */
export function ukOffset(epoch: number): number {
  const c = ukClock(epoch);
  return Math.round((c.day + c.minutes * 6e4 - epoch) / 6e4);
}

/** The instant a UK clock shows this many minutes after midnight on this day. */
export function instant(day: number, minutes: Minutes): number {
  const wall = day + minutes * 6e4;
  return wall - ukOffset(wall - ukOffset(wall) * 6e4) * 6e4;
}

/* ---------- writing times ---------- */

const two = (n: number): string => String(n).padStart(2, "0");
const wrap = (m: Minutes): number => ((Math.floor(m) % 1440) + 1440) % 1440;

/** 5:46, or 5:46 am */
export function time12(m: Minutes, suffix = false): string {
  const w = wrap(m), h = Math.floor(w / 60);
  return `${h % 12 || 12}:${two(w % 60)}${suffix ? (h < 12 ? " am" : " pm") : ""}`;
}

/** 05:46 */
export function time24(m: Minutes): string {
  const w = wrap(m);
  return `${two(Math.floor(w / 60))}:${two(w % 60)}`;
}
