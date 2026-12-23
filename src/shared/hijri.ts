import { DAY_MS } from "./times.ts";

const LONG = ["Muharram", "Safar", "Rabi al-Awwal", "Rabi al-Thani", "Jumada al-Ula", "Jumada al-Thani", "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhul Qadah", "Dhul Hijjah"];
const SHORT = ["Muharram", "Safar", "Rabi I", "Rabi II", "Jumada I", "Jumada II", "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhul Qadah", "Dhul Hijjah"];
/** For the narrow first column of the month on a phone. */
const BRIEF = ["Muhar.", "Safar", "Rabi I", "Rabi II", "Jum. I", "Jum. II", "Rajab", "Shaban", "Ramad.", "Shaww.", "Qadah", "Hijjah"];

export interface Hijri {
  day: number;
  month: string;
  short: string;
  brief: string;
  /** 1 is Muharram, 9 is Ramadan. */
  number: number;
  year: number;
}

let format: Intl.DateTimeFormat | undefined;

/** The Umm al-Qura date, which matches the Hijri column of the mosque's timetable. `shift` moves it for moon sighting. */
export function hijri(ms: number, shift = 0): Hijri {
  format ??= new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric" });
  const p: Record<string, number> = {};
  for (const part of format.formatToParts(new Date(ms + shift * DAY_MS))) p[part.type] = parseInt(part.value, 10);
  const m = p.month! - 1;
  return { day: p.day!, month: LONG[m]!, short: SHORT[m]!, brief: BRIEF[m]!, number: m + 1, year: p.year! };
}
