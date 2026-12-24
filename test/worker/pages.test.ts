import { expect, test, vi } from "vitest";
import type { Payload } from "../../src/shared/site.ts";
import { addDays, formatDay, toDate, toMs, ukClock } from "../../src/shared/times.ts";
import { daysFrom, get, ORIGIN, save, send, times } from "./visitor.ts";

const PAGES = ["/", "/timetable", "/ramadan", "/tv"];
const today = toDate(ukClock(Date.now()).day);

/** What the page's own script reads. */
const dataOf = (html: string): Payload => JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(html)![1]!) as Payload;

/** What WhatsApp and other apps show of a link to the page. */
const sharedLink = (html: string): Record<string, string> =>
  Object.fromEntries([...html.matchAll(/<meta property="og:(\w+)" content="(.*?)">/g)].map(([, name, says]) => [name!, says!]));

test.each([...PAGES, "/?date=2027-01-05", "/timetable?month=2027-02"])("%s carries the whole timetable, so that a stored copy goes on working", async (path) => {
  await save(daysFrom(today, 40));
  await send("POST", "/admin/api/notices", { title: "Eid prayer" });
  const response = await get(path), { now, ...payload } = await times();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(dataOf(await response.text())).toEqual(payload);
});

test("a shared link introduces the mosque, and doesn’t hold times that are old by the next day", async () => {
  await save(daysFrom(today, 3));
  await send("PUT", "/admin/api/site", { name: "Masjid Test" });
  const html = await (await get("/?date=2027-01-05")).text();
  expect(sharedLink(html)).toEqual({
    title: "Masjid Test",
    description: "Daily prayer and Jama’ah times, live on your phone.",
    type: "website",
    url: `${ORIGIN}/`,
    image: `${ORIGIN}/icons/link-preview.png`,
  });
  // The tab and search engines still get the day itself.
  expect(html).toContain("<title>Masjid Test: prayer times today</title>");
  expect(html).toMatch(/<meta name="description" content="Jama’ah times for .*?: Fajr 7:00 am, /);
});

test("a shared month is that month, and this month is the plain address, whichever way it was opened", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime("2027-03-10T12:00:00Z");
  await save(daysFrom("2027-03-10", 60));
  for (const [path, month, address] of [
    ["/timetable?month=2027-04&from=chat", "2027-04", "/timetable?month=2027-04"],
    ["/timetable?month=2027-03", "2027-03", "/timetable"],
    ["/timetable", "2027-03", "/timetable"],
  ] as const) {
    const html = await (await get(path)).text(), shared = sharedLink(html);
    expect(shared.title).toBe(`${formatDay(toMs(`${month}-01`), { month: "long", year: "numeric" })} timetable, UWAIS Foundation`);
    expect(shared.url).toBe(ORIGIN + address);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${address}">`);
  }
});

test("visitors can turn to next year from 1 December on a UK clock, and every page has its times before that", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await save(daysFrom("2027-11-01", 100));
  const january = async (): Promise<[title: string, link: boolean, data: boolean]> => {
    const html = await (await get("/timetable?month=2028-01")).text();
    return [/<title>(\S+ \d+)/.exec(html)![1]!, html.includes('data-month="2028-01"'), dataOf(html).days.some(([date]) => date === "2028-01-01")];
  };
  vi.setSystemTime("2027-11-30T23:59:00Z");
  expect(await january()).toEqual(["December 2027", false, true]);
  vi.setSystemTime("2027-12-01T00:01:00Z");
  expect(await january()).toEqual(["January 2028", true, true]);
});

test("Ramadan has a page of its own, which the months lead to and which says what it is when it is shared", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime("2027-01-15T12:00:00Z");
  await save(daysFrom("2027-01-01", 365));
  const html = await (await get("/ramadan")).text(), shared = sharedLink(html);
  expect(shared.title).toMatch(/^Ramadan 14\d\d timetable, UWAIS Foundation$/);
  expect(shared.description).toMatch(/^The end of Suhoor, Iftar and the Jama’ah times for every day of Ramadan 14\d\d\.$/);
  expect(shared.url).toBe(`${ORIGIN}/ramadan`);
  // Before the page’s script runs: some or all of its days, and the way to the months and back.
  expect(html.match(/<tr class="day-row/g)!.length).toBeGreaterThan(0);
  expect(html.match(/<a href="\/timetable\?month=/g)!.length).toBeGreaterThan(11);
  expect(html).toMatch(/<a href="\/ramadan" aria-current="true">/);
  expect(await (await get("/timetable")).text()).toMatch(/<a href="\/ramadan">/);
});

test("the Ramadan calendar starts on the day that the office has chosen", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime("2027-01-15T12:00:00Z");
  await save(daysFrom("2027-01-01", 365));
  const first = async (): Promise<string> => /<td class="hj">(.*?)<\/td>/.exec(await (await get("/ramadan")).text())![1]!;
  expect(await first()).toContain("Mon 8 Feb");
  await send("PUT", "/admin/api/site", { ramadan: "2027-02-09" });
  expect(await first()).toContain("Tue 9 Feb");
});

test("without times for Ramadan its page says so, and the months don’t lead to it", async () => {
  expect(await (await get("/ramadan")).text()).toContain("There are no times for Ramadan yet.");
  expect(await (await get("/timetable")).text()).not.toContain('href="/ramadan"');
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

test("only the TV has a column of its own for Jumu’ah", async () => {
  expect(await (await get("/tv")).text()).toContain('class="c hd jumuah"><span>Jumu’ah</span>');
  expect(await (await get("/")).text()).not.toContain("c hd jumuah");
});

test.each(["/no-such-page", "/index.html", "/tv.html", "/ramadan.html", "/ramadan/1448", "/404", "/404.html", "/timetable/2027"])("%s is not a page", async (path) => {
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
