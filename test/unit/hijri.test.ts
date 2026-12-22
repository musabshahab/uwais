import { expect, test } from "vitest";
import { hijri } from "../../src/shared/hijri.ts";
import { toMs } from "../../src/shared/times.ts";

test.each([
  ["2026-12-22", 13, "Rajab", 1448],
  ["2027-01-01", 23, "Rajab", 1448],
  ["2027-02-08", 1, "Ramadan", 1448],
  ["2027-12-31", 3, "Shaban", 1449],
])("%s is %i %s %i", (date, day, month, year) => {
  expect(hijri(toMs(date))).toMatchObject({ day, month, year });
});

test("moves with the moon", () => {
  expect(hijri(toMs("2027-02-08"), -1)).toMatchObject({ month: "Shaban", year: 1448 });
  expect(hijri(toMs("2027-02-08"), 1)).toMatchObject({ day: 2, month: "Ramadan" });
});

test("a short name where there is little room", () => {
  expect(hijri(toMs("2026-10-15"))).toMatchObject({ month: "Jumada al-Ula", short: "Jumada I" });
});
