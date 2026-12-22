/** Reading a time as people type it: 1930, 19.30, 7:30pm or 19:30. */

import type { Field, Minutes } from "../../shared/times.ts";

const TIME = /^(\d{1,2})\s*[:.,h -]?\s*([0-5]\d)\s*(?:([ap])\.?\s*m?\.?)?$/i;
const HOUR = /^(\d{1,2})\s*([ap])\.?\s*m\.?$/i;

/** The hours, as a 12-hour clock shows them, that can only be meant as pm in each column. */
const PM: Partial<Record<Field, [number, number]>> = {
  dhuhr: [1, 4], dhuhr_jamaat: [1, 4], jumuah: [1, 4],
  asr: [1, 9], asr_jamaat: [1, 9],
  maghrib: [2, 11], maghrib_jamaat: [2, 11],
  isha: [4, 11], isha_jamaat: [4, 11],
};

export function readTyped(text: string, field: Field): Minutes | null {
  const typed = text.trim(), full = TIME.exec(typed), short = full ? null : HOUR.exec(typed);
  const [hours, minutes, half] = full ? [full[1]!, full[2]!, full[3]] : short ? [short[1]!, "00", short[2]] : [];
  if (!hours) return null;
  let h = Number(hours);
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half.toLowerCase() === "p" ? 12 : 0);
  } else {
    if (h > 23) return null;
    const pm = PM[field];
    // "7:45" for Isha is 19:45. "07:45" was typed as a 24-hour time, so it is left alone and checked as it stands.
    if (pm && hours[0] !== "0" && h >= pm[0] && h <= pm[1]) h += 12;
  }
  const time = h * 60 + Number(minutes);
  // An Isha after midnight still belongs to its day.
  return (field === "isha" || field === "isha_jamaat") && time < 240 ? time + 1440 : time;
}
