import { expect, test, vi } from "vitest";
import { addDays, toDate, ukClock } from "../../src/shared/times.ts";
import { dayRow, daysFrom, get, packed, save, send, times } from "./visitor.ts";

const today = toDate(ukClock(Date.now()).day);
const notice = (title: string, from: string | null, until: string | null): Promise<Response> => send("POST", "/admin/api/notices", { title, from, until });
const titles = async (): Promise<string[]> => (await times()).notices.map((n) => n.title);

test("gives everything a page needs, and the server's clock", async () => {
  await save(daysFrom(today, 2));
  const response = await get("/api/times"), body = await response.json<Record<string, unknown>>();
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(Object.keys(body).sort()).toEqual(["build", "days", "notices", "now", "site", "version"]);
  expect(body).toMatchObject({ build: "test", site: { name: "UWAIS Foundation" }, notices: [], days: packed(daysFrom(today, 2)) });
  expect(Math.abs(Number(body.now) - Date.now())).toBeLessThan(2000);
});

test("works before there is any timetable", async () => {
  expect(await times()).toMatchObject({ days: [], notices: [] });
});

test("a page that is up to date gets a tiny answer, until something changes", async () => {
  const { version, build } = await times();
  const answer = await times(`${version}-${build}`);
  expect(answer).toEqual({ same: true, now: expect.any(Number) });
  await save([dayRow(today)]);
  expect(await times(`${version}-${build}`)).toMatchObject({ version: version + 1, days: packed([dayRow(today)]) });
});

test("a page from another version of the site gets the full answer", async () => {
  const { version } = await times();
  for (const have of [`${version}-older`, `${version - 1}-test`, `${version}`, "nonsense"]) expect(await times(have)).toMatchObject({ version, build: "test" });
});

test("covers whole months, from the month before last to the end of next year, and no more", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const days = ["2026-10-31", "2026-11-01", "2027-01-31", "2028-12-31", "2029-01-01"];
  for (const time of ["2027-01-01T12:00:00Z", "2027-01-31T12:00:00Z"]) {
    vi.setSystemTime(time);
    await save(days.map((date) => dayRow(date)));
    expect((await times()).days.map(([date]) => date), time).toEqual(days.slice(1, -1));
  }
});

test("leaves out announcements that are over, and sends the ones still to come", async () => {
  await notice("Over", null, addDays(today, -1));
  await notice("Last day", null, today);
  await notice("Always", null, null);
  await notice("Next week", addDays(today, 7), null);
  expect((await titles()).sort()).toEqual(["Always", "Last day", "Next week"]);
});

test("an announcement ends at midnight on a UK clock, with no write to say so", async () => {
  await notice("Last day", null, "2027-07-01");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime("2027-07-01T22:59:00Z");
  expect(await titles()).toEqual(["Last day"]);
  vi.setSystemTime("2027-07-01T23:01:00Z");
  expect(await titles()).toEqual([]);
});
