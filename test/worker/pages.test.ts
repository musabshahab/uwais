import { expect, test } from "vitest";
import { addDays, toDate, ukClock } from "../../src/shared/times.ts";
import { daysFrom, get, save, send, times } from "./visitor.ts";

const PAGES = ["/", "/timetable", "/tv"];
const today = toDate(ukClock(Date.now()).day);

/** What the page's own script reads. */
const dataOf = (html: string): unknown => JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(html)![1]!);

test.each([...PAGES, "/?date=2027-01-05", "/timetable?month=2027-02"])("%s carries the whole timetable, so that a stored copy goes on working", async (path) => {
  await save(daysFrom(today, 40));
  await send("POST", "/admin/api/notices", { title: "Eid prayer" });
  const response = await get(path), { now, ...payload } = await times();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(dataOf(await response.text())).toEqual(payload);
});

test("what the office types is shown as text and never run", async () => {
  const nasty = `</script><img src=x onerror="alert(1)">'&`;
  await send("PUT", "/admin/api/site", { name: nasty, address: nasty, phone: nasty, email: nasty });
  await send("POST", "/admin/api/notices", { label: nasty, title: nasty, body: nasty, tv: nasty });
  for (const path of [...PAGES, "/no-such-page"]) {
    const html = await (await get(path)).text();
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("</script><");
  }
  expect(dataOf(await (await get("/")).text())).toMatchObject({ site: { name: nasty }, notices: [{ title: nasty, body: nasty }] });
});

test.each(["/no-such-page", "/index.html", "/tv.html", "/404", "/404.html", "/timetable/2027"])("%s is not a page", async (path) => {
  const response = await get(path);
  expect(response.status).toBe(404);
  expect(await response.text()).toContain("There’s nothing here");
});

test.each([
  ["Masjid Test", "Masjid Test"],
  ["UWAIS Foundation", "UWAIS"],
  ["The Mosque of Uwais", "The Mosque"],
  ["Uwais-Foundation", "Uwais-Foundation"],
])("the installed app is called what the mosque calls itself: %s", async (name, short) => {
  await send("PUT", "/admin/api/site", { name });
  // A browser that has the old manifest must hear of the new name too.
  const response = await get("/manifest.webmanifest", { "if-none-match": '"1"' });
  expect(response.headers.get("content-type")).toBe("application/manifest+json");
  expect(await response.json()).toMatchObject({ name, short_name: short, start_url: "/", display: "standalone" });
});

test("a file that is missing for a moment, while a new version goes live, is asked for again next time", async () => {
  const response = await get("/assets/index-Gone1234.js");
  expect([response.status, response.headers.get("cache-control")]).toEqual([404, "no-cache"]);
});

test("a day without times says so, and not that the timetable ends", async () => {
  await save(daysFrom(addDays(today, 1), 3));
  const detail = async (n: number): Promise<string> => /id="when">(.*?)</.exec(await (await get(`/?date=${addDays(today, n)}`)).text())![1]!;
  expect(await detail(1)).toMatch(/^Daylight from /);
  expect(await detail(9)).toBe("There are no times for this day yet.");
});

test("a browser that already has a file is told so, not that it is gone", async () => {
  const first = await get("/robots.txt");
  expect(first.status).toBe(200);
  expect((await get("/robots.txt", { "if-none-match": first.headers.get("etag")! })).status).toBe(304);
});
