import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { Timetable } from "../src/shared/day.ts";
import { monthBody } from "../src/shared/month.ts";
import { ramadanBody, ramadanOf } from "../src/shared/ramadan.ts";
import { toMs, type DayTuple } from "../src/shared/times.ts";

/* These read the timetable in the local database: run `npm run load -- seed/2026-12.csv seed/2027.csv` first.
   The browser is set to Tokyo (playwright.config.ts), so any time that ignored the UK clock would show. */

/** The days of the seed files. */
let timetable: DayTuple[] = [];
/** The first day of Ramadan if the office has chosen one. */
let firstFast = "";

/** With the times of Ramadan as the mosque has them: Fajr 20 and Maghrib 10 minutes after they begin. */
const ramadanTimes = (days: DayTuple[]): DayTuple[] =>
  days.map((day) => (day[0] >= "2027-02-08" && day[0] <= "2027-03-08" ? day.with(7, day[1] + 20).with(10, day[5] + 10) as DayTuple : day));

/** Lets the server answer, with these changes to what it says. */
async function answer(route: Route, changes: (times: { version: number; days?: DayTuple[]; site?: object }) => object | Promise<object>, url?: string): Promise<void> {
  const times = await (await route.fetch(url ? { url } : {})).json();
  // Only a full answer has days in it. The tests of the admin page run at the same time, and one moves Ramadan.
  if (times.days) Object.assign(times, { days: timetable, site: { ...times.site, ramadan: firstFast } });
  await route.fulfill({ json: { ...times, ...(await changes(times)) } });
}

// The server sends only the months around its own today, but these tests open pages at moments in 2027, whenever they
// run. So every page and every answer gets the whole timetable, or they would start to fail in the spring of 2027.
test.beforeEach(async ({ page, request }) => {
  const { days } = (await (await request.get("/admin/api/state")).json()) as { days: DayTuple[] };
  firstFast = "";
  timetable = days.filter(([date]) => date >= "2026-12-22" && date <= "2027-12-31");
  expect(timetable, "days in the local database: see the top of this file").toHaveLength(375);
  await page.route(/\/api\/times/, (route) => answer(route, () => ({})));
  await page.route(({ pathname }) => ["/", "/timetable", "/ramadan", "/tv"].includes(pathname), async (route) => {
    const response = await route.fetch(), html = await response.text();
    const body = html.replace(/(?<=<script type="application\/json" id="data">).*?(?=<\/script>)/s, (data) => {
      const payload = JSON.parse(data);
      return JSON.stringify({ ...payload, days: timetable, site: { ...payload.site, ramadan: firstFast } }).replace(/</g, "\\u003c");
    });
    await route.fulfill({ response, body });
  });
});
// The page may still be asking for news as a test ends.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

/** Opens a page at a moment, with a server that agrees what time it is. */
async function openAt(page: Page, path: string, time: string, serverTime = time): Promise<void> {
  await page.clock.install({ time: new Date(time) });
  const ahead = Date.parse(serverTime) - Date.parse(time);
  await page.route("**/api/times*", (route) => answer(route, async () => ({ now: (await page.evaluate(() => Date.now())) + ahead })));
  const answered = page.waitForResponse("**/api/times*");
  await page.goto(path);
  await answered;
  await page.clock.runFor(1000);
}

const words = (page: Page): Promise<string> => page.locator("h1").innerText().then((t) => t.replace(/\s+/g, " "));

const middle = async (what: Locator): Promise<[number, number]> => {
  const { x, y, width, height } = (await what.boundingBox())!;
  return [x + width / 2, y + height / 2];
};

test("counts down to the Jama’ah, with seconds", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  expect(await words(page)).toMatch(/^Dhuhr Jama’ah in 1\s?h 44\s?min 5\d\s?s$/);
  await expect(page.locator("#when")).toHaveText("Begins 12:20 pm, Jama’ah 12:45 pm");
});

test("the TV counts Maghrib to its Athan, then to its Jama’ah, then asks for silence for two minutes", async ({ page }) => {
  await openAt(page, "/tv", "2027-01-14T16:09:50Z");
  expect(await words(page)).toMatch(/^Maghrib Athan in \d\s?s$/);
  await page.clock.fastForward(12_000);
  expect(await words(page)).toMatch(/^Maghrib Jama’ah in 4\s?min \d\d\s?s$/);

  const silence = page.getByText("Please put your phone on silent");
  await page.clock.fastForward("04:40");
  await expect(silence).toBeHidden();
  await page.clock.fastForward(20_000);
  await expect(silence).toBeVisible();
  await expect(page.locator("#quiet")).toHaveText("Maghrib Jama’ah");
  await page.clock.fastForward("01:40");
  await expect(silence).toBeVisible();
  await page.clock.fastForward(25_000);
  await expect(silence).toBeHidden();
  expect(await words(page)).toMatch(/^Isha Jama’ah in /);
});

interface Sun {
  /** How much of it can be seen above the hills, from 0 to 1. */
  shows: number;
  /** The place of its middle, from 0 at the left and the top of the sky to 1. */
  x: number;
  y: number;
  /** How many pixels its edge is away from the nearest words. */
  clear: number;
}
const sunAt = (page: Page): Promise<Sun> => page.evaluate(() => {
  const sun = document.getElementById("disc")!.getBoundingClientRect(), sky = document.getElementById("sky")!.getBoundingClientRect();
  const hills = document.querySelector<SVGGeometryElement>("#town .t-far")!, turn = hills.getScreenCTM()!.inverse(), steps = 200;
  let shows = 0;
  for (let k = 0; k < steps; k++) {
    const place = new DOMPoint(sun.left + sun.width / 2, sun.top + (sun.height * k) / steps).matrixTransform(turn);
    if (place.y < 160 && !hills.isPointInFill(place)) shows++;
  }
  // Out of sight at night, wherever it stands.
  const light = Number(getComputedStyle(document.getElementById("disc")!).opacity);
  const x = sun.left + sun.width / 2, y = sun.top + sun.height / 2, range = document.createRange();
  // On a phone the times stand in the sky too.
  const times = document.getElementById("times")!.getBoundingClientRect().bottom < sky.bottom ? ", #times" : "";
  const gaps = Array.from(document.querySelectorAll(`h1 span, #when, .day p, .clock, #moon, .step button${times}`), (el) => {
    range.selectNodeContents(el);
    const r = (el.matches("p, span") ? range : el).getBoundingClientRect();
    return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) - sun.width / 2;
  });
  return { shows: (shows / steps) * light, x: (x - sky.left) / sky.width, y: (y - sky.top) / sky.height, clear: Math.min(...gaps) };
});

/** Opens a page whose time can jump on, and gives the sun after each jump. */
async function openToJump(page: Page, path: string, time: string): Promise<(time: string) => Promise<Sun>> {
  await openAt(page, path, time);
  // The page asks for the time after every jump. An answer that comes after the next one would set its clock back.
  await page.route("**/api/times*", (route) => route.abort());
  return async (next) => {
    await page.clock.setSystemTime(next);
    await page.clock.runFor(1000);
    return sunAt(page);
  };
}

for (const [name, path, viewport] of [
  ["on a computer", "/", { width: 1440, height: 860 }],
  ["on a phone", "/", { width: 390, height: 844 }],
  ["on a small phone", "/", { width: 360, height: 640 }],
  ["on the TV", "/tv", { width: 1920, height: 1080 }],
  ["on an upright TV", "/tv", { width: 1080, height: 1920 }],
  ["on an upright TV that is nearly square", "/tv", { width: 1024, height: 1280 }],
] as const) {
  test(`the sun never touches the words, ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const at = await openToJump(page, path, "2027-06-21T03:50:00Z");
    // The longest day, when it goes up the furthest: every hour from 5 am to 9 pm.
    for (let hour = 4; hour <= 20; hour++) {
      const sun = await at(new Date(Date.UTC(2027, 5, 21, hour)).toISOString());
      expect(sun.shows, `at ${hour + 1}:00`).toBeGreaterThan(0.1);
      expect(sun.clear, `at ${hour + 1}:00`).toBeGreaterThan(5);
    }
  });
}

test("the sun keeps its size on another day, in a low window too", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 500 });
  await openAt(page, "/", "2027-06-21T11:00:00Z");
  const size = async (): Promise<number> => (await page.locator("#disc").boundingBox())!.width, before = await size();
  await page.getByRole("button", { name: "Day after" }).click();
  await expect(page.getByRole("button", { name: "Back to today" })).toBeVisible();
  // The page measures itself again once the button is there.
  await page.waitForTimeout(500);
  expect(await size()).toBeCloseTo(before, 1);
});

for (const [name, path, viewport, higher] of [
  ["on a computer", "/", { width: 1440, height: 860 }, 0.12],
  // There is less sky under the times, so the arcs are flatter.
  ["on a phone", "/", { width: 390, height: 844 }, 0.05],
  ["on the TV", "/tv", { width: 1920, height: 1080 }, 0.12],
] as const) {
  test(`the sun comes up on the left at sunrise and is gone on the right at Maghrib, on a bigger arc in summer, ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const at = await openToJump(page, path, "2026-12-24T08:20:00Z");
    const tops: number[] = [], starts: number[] = [];
    for (const [rise, noon, set] of [["2026-12-24T08:27:00Z", "2026-12-24T12:05:00Z", "2026-12-24T15:43:00Z"], ["2027-06-21T03:24:00Z", "2027-06-21T12:07:30Z", "2027-06-21T20:51:00Z"]] as const) {
      const from = (time: string, minutes: number): string => new Date(Date.parse(time) + minutes * 6e4).toISOString();
      expect((await at(from(rise, -2))).shows).toBe(0);
      const up = await at(from(rise, 3));
      expect(up.shows).toBeGreaterThan(0.1);
      expect(up.x).toBeLessThan(0.16);
      const top = await at(noon);
      expect(top.shows).toBe(1);
      expect(top.x).toBeCloseTo(0.5, 1);
      const low = await at(from(set, -3));
      expect(low.shows).toBeGreaterThan(0.1);
      expect(low.x).toBeGreaterThan(0.84);
      expect((await at(from(set, 1))).shows).toBe(0);
      await at(from(set, 180));
      await expect(page.locator("#disc")).toHaveCSS("opacity", "0");
      starts.push(up.x);
      tops.push(top.y);
    }
    expect(starts[1]).toBeLessThan(starts[0]! - 0.03);
    expect(tops[1]).toBeLessThan(tops[0]! - higher);
  });
}

test("on a short phone the sun comes clear of the hills in winter too", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const at = await openToJump(page, "/", "2026-12-24T09:00:00Z");
  for (const time of ["2026-12-24T12:05:00Z", "2027-01-14T12:12:00Z"]) {
    const { shows, clear } = await at(time);
    expect(shows, time).toBeGreaterThan(0.6);
    expect(clear, time).toBeGreaterThan(8);
  }
});

for (const [name, path] of [["the home page", "/"], ["the TV", "/tv"]] as const) {
  test(`no star stands behind the words on ${name}, also when these change`, async ({ page }) => {
    /** The stars' brightest point in the whole sky, and behind the words, from 0 to 255. */
    const stars = () => page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>("#stars")!, box = canvas.getBoundingClientRect(), ratio = canvas.width / box.width;
      const brightest = (x: number, y: number, w: number, h: number): number =>
        canvas.getContext("2d")!.getImageData(x, y, Math.max(1, w), Math.max(1, h)).data.reduce((most, value, i) => (i % 4 === 3 ? Math.max(most, value) : most), 0);
      const words = Array.from(document.querySelectorAll("h1 span, #when, #back:not([hidden])"), (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = (el.id === "back" ? el : range).getBoundingClientRect();
        return brightest((r.left - box.left) * ratio, (r.top - box.top) * ratio, r.width * ratio, r.height * ratio);
      });
      return { sky: brightest(0, 0, canvas.width, canvas.height), words: Math.max(...words) };
    });
    await openAt(page, path, "2026-12-24T19:40:00Z");
    expect(await words(page)).toMatch(/^Isha Jama’ah in /);
    const isha = await stars();
    expect(isha.sky).toBeGreaterThan(100);
    expect(isha.words).toBe(0);
    await page.clock.fastForward("00:10:00");
    await expect.poll(() => words(page)).toMatch(/^Fajr Jama’ah in /);
    await expect.poll(async () => (await stars()).words).toBe(0);
    if (path === "/tv") return;
    await page.getByRole("button", { name: "Day after" }).click();
    await expect(page.getByRole("button", { name: "Back to today" })).toBeVisible();
    await expect.poll(async () => (await stars()).words).toBe(0);
  });
}

test("Friday counts down to Jumu’ah instead of Dhuhr", async ({ page }) => {
  await openAt(page, "/", "2027-06-18T11:00:00Z");
  expect(await words(page)).toMatch(/^Jumu’ah in 1\s?h 29\s?min/);
  await expect(page.locator("#when")).toHaveText("Dhuhr begins 1:12 pm, Jumu’ah 1:30 pm");
});

test("a TV whose own clock is wrong still shows the right time", async ({ page }) => {
  await openAt(page, "/tv", "2027-01-14T13:37:00Z", "2027-01-14T16:05:00Z");
  await expect(page.locator("#clock")).toHaveText("4:05pm");
});

test("a TV that puts its own clock right asks again at once", async ({ page }) => {
  await openAt(page, "/tv", "2027-01-14T13:37:00Z", "2027-01-14T16:05:00Z");
  await page.unroute("**/api/times*");
  await page.route("**/api/times*", (route) => answer(route, () => ({ now: Date.parse("2027-01-14T16:06:00Z") })));
  const answered = page.waitForResponse("**/api/times*");
  await page.clock.setSystemTime("2027-01-14T16:06:00Z");
  await page.clock.runFor(1000);
  await answered;
  await page.clock.runFor(1000);
  await expect(page.locator("#clock")).toHaveText("4:06pm");
});

test("a TV that starts before the internet does asks again soon", async ({ page }) => {
  await page.clock.install({ time: "2027-01-14T13:37:00Z" });
  await page.route("**/api/times*", (route) => route.abort());
  await page.goto("/tv");
  await expect(page.locator("#clock")).toHaveText("1:37pm");
  await page.unroute("**/api/times*");
  await page.route("**/api/times*", (route) => route.fulfill({ json: { same: true, now: Date.parse("2027-01-14T16:05:00Z") } }));
  await page.clock.fastForward(21_000);
  await page.clock.runFor(1000);
  await expect(page.locator("#clock")).toHaveText("4:05pm");
});

/** What the line along the bottom of the TV says in turn. Each has to fit on the screen, and none may push the times up. */
async function tickerLines(page: Page, turns: number): Promise<string> {
  const ticker = page.locator("#ticker"), { y, height } = (await ticker.boundingBox())!, seen = new Set<string>();
  expect(y + height).toBeLessThan(page.viewportSize()!.height);
  for (let n = 0; n < turns; n++) {
    const line = await ticker.innerText();
    seen.add(line);
    expect(await ticker.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight), line).toBe(true);
    expect(await ticker.boundingBox(), line).toMatchObject({ y, height });
    // One line fades out before the next is written.
    for (const wait of [11_000, 1000]) await page.clock.fastForward(wait);
  }
  return [...seen].join("; ");
}

/** The TV's column for Jumu’ah, as its three words. */
const jumuahOnTv = (page: Page): Promise<string[]> => page.locator("#times .jumuah").allInnerTexts();

for (const [width, height] of [[1920, 1080], [1280, 720], [1080, 1920], [1024, 1280], [810, 1010]] as const) {
  test(`Jumu’ah has a place of its own among the times of a ${width} by ${height} TV, and everything fits`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openAt(page, "/tv", "2026-12-24T11:00:00Z");
    expect(await jumuahOnTv(page)).toEqual(["Jumu’ah", "Friday", "12:45"]);
    // As large as the others.
    const size = (what: string): Promise<string> => page.locator(what).evaluate((e) => getComputedStyle(e).fontSize);
    expect(await size("#times .ja.jumuah")).toBe(await size('#times .ja[data-i="2"]'));
    const crowded = await page.locator("#times .c:visible").evaluateAll((cells) => cells.filter((e) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      return range.getBoundingClientRect().width > e.getBoundingClientRect().width;
    }).map((e) => e.textContent));
    expect(crowded).toEqual([]);
    // Nothing covers it, and nothing is off the screen.
    const [land, last, others] = [(await page.locator("#land").boundingBox())!, (await page.locator("#times .ja.jumuah").boundingBox())!, (await page.locator("#times .ja[data-i='5']").boundingBox())!];
    expect(land.y + land.height).toBeLessThanOrEqual(height + 0.5);
    expect(last.y + last.height).toBeLessThan(height);
    expect(last.x + last.width).toBeLessThan(width);
    if (width > height) expect(last.x).toBeGreaterThan(others.x + others.width);
    else expect(last.y).toBeGreaterThan(others.y + others.height);
    // With nothing to tell that day, the line along the bottom takes no room.
    await expect(page.locator("#ticker")).toHaveText("");
    expect((await page.locator("#ticker").boundingBox())!.height).toBe(0);
    // The words over the sky stay clear of the times.
    const when = (await page.locator("#when").boundingBox())!;
    expect(when.y + when.height).toBeLessThan(land.y);
  });
}

test("on a Friday the TV has Jumu’ah in the place of Dhuhr only, and the next one from Saturday", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  // The Friday before the clocks change, so that the next Jumu’ah is at the time of the summer.
  await openAt(page, "/tv", "2027-03-26T12:00:00Z");
  await expect(page.locator('#times .hd[data-i="2"]')).toHaveText("Jumu’ah");
  await expect(page.locator('#times .ja[data-i="2"]')).toHaveText("12:45");
  await expect(page.locator("#times .jumuah").first()).toBeHidden();
  /** How far the mark is from the middle of its column, once it has come to rest. */
  const off = async (): Promise<number> => {
    const [mark, column] = await Promise.all(["#pillar", "#times .hd.on"].map((what) => middle(page.locator(what))));
    return Math.round(Math.abs(mark![0] - column![0]));
  };
  await expect.poll(off).toBe(0);
  await page.clock.fastForward("12:02:00");
  await page.clock.runFor(2000);
  await expect(page.locator("#greg")).toHaveText("Saturday 27 March");
  await expect(page.locator('#times .hd[data-i="2"]')).toHaveText("Dhuhr");
  expect(await jumuahOnTv(page)).toEqual(["Jumu’ah", "Friday", "1:30"]);
  // The mark moves along with the narrower columns.
  await expect.poll(off).toBe(0);
});

test("the buttons on the TV hide none of the times", async ({ page }) => {
  for (const [width, height] of [[1920, 1080], [1280, 720], [1080, 1920]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/tv");
    await page.mouse.move(200, 200);
    const [button, land] = [(await page.locator("#full").boundingBox())!, (await page.locator("#land").boundingBox())!];
    expect(button.y + button.height).toBeLessThan(land.y);
    expect(button.y).toBeGreaterThan(height * 0.3);
  }
});

for (const [width, height] of [[1920, 1080], [1280, 720], [1080, 1920]] as const) {
  test(`the buttons on a ${width} by ${height} TV don’t cover the words that ask for silence`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // With a line along the bottom, which moves the buttons up.
    await openAt(page, "/tv", "2027-01-14T12:45:20Z");
    await expect(page.locator("#ticker")).toContainText("Asr Jama’ah 2:45 pm");
    await expect(page.locator(".quiet")).toBeVisible();
    await page.mouse.move(200, 200);
    const [button, words] = [(await page.locator("#full").boundingBox())!, (await page.locator(".quiet p").last().boundingBox())!];
    expect(button.y).toBeGreaterThan(words.y + words.height);
    expect(button.y + button.height).toBeLessThan(height);
  });
}

/** Fajr’s Jama’ah as it is in Ramadan: 20 minutes after Fajr begins, and so at another time every day. */
const fajrInRamadan = (days: DayTuple[]): DayTuple[] => days.map((day) => (day[0] >= "2027-02-08" && day[0] <= "2027-03-08" ? (day.with(7, day[1] + 20) as DayTuple) : day));

test("Today says of a Fajr that moves with the sun that its new time doesn’t stay", async ({ page }) => {
  timetable = fajrInRamadan(timetable);
  await openAt(page, "/", "2027-02-07T11:00:00Z");
  const fajr = page.locator(".changes li", { hasText: "Monday 8 Feb" }), words = fajr.getByText("and then changing daily");
  for (const width of [1280, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(words).toBeVisible();
    // Under the time, on one line.
    const [time, under] = [(await fajr.locator("b", { hasText: "6:26" }).boundingBox())!, (await words.boundingBox())!];
    expect(under.y).toBeGreaterThanOrEqual(time.y + time.height - 4);
    expect(under.height).toBeLessThan(32);
  }
  await expect(page.locator(".changes small")).toHaveCount(1);
});

// The last one is a tablet held upright, which has no room for the two rows of an upright TV.
for (const [width, height] of [[1920, 1080], [1280, 720], [1080, 1920], [810, 1010]] as const) {
  test(`every line along the bottom of a ${width} by ${height} TV fits`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // The clocks change that week, so every jamaat does.
    await openAt(page, "/tv", "2027-03-23T11:00:00Z");
    const all = await tickerLines(page, 12);
    for (const change of ["Fajr", "Dhuhr", "Asr", "Isha"]) expect(all).toMatch(new RegExp(`From Sunday 28 March: [^;]*${change} Jama’ah`));
  });

  test(`a ${width} by ${height} TV says of a Fajr that moves with the sun that its new time doesn’t stay`, async ({ page }) => {
    timetable = fajrInRamadan(timetable);
    await page.setViewportSize({ width, height });
    await openAt(page, "/tv", "2027-02-07T11:00:00Z");
    const all = await tickerLines(page, 6);
    // In one piece, on the tablet too.
    expect(all).toContain("From Monday 8 February: Fajr Jama’ah 6:26 am and then changing daily");
  });

  test(`announcements as long as they can be fit on a ${width} by ${height} TV in pieces, also when they start like a line of new times`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openAt(page, "/tv", "2027-02-02T11:00:00Z");
    const notices = [
      "From Monday 1 March: Quran classes for children aged 5 to 12 will be held in the main hall every weekday straight after Asr until Maghrib",
      "From Friday 5 March we collect food for families in need. Please bring to the office before Asr: tins, rice, oil, dried fruit and toiletries",
    ].map((tv, id) => ({ id, label: "", title: "News", body: "", tv, sky: "day", from: null, until: null }));
    await page.unroute("**/api/times*");
    await page.route("**/api/times*", (route) => answer(route, async ({ version }) => ({
      version: version + 1, days: timetable, notices, now: await page.evaluate(() => Date.now()),
    }), new URL("/api/times", page.url()).href));
    await page.clock.fastForward("06:00");
    const all = await tickerLines(page, 14);
    expect(all).toContain("From Monday 1 March: Quran classes");
    // Not a word is lost between the pieces, wherever they are cut.
    const whole = all.replace(/; (From Monday 1 March: )?/g, " ");
    for (const { tv } of notices) expect(whole).toContain(tv.replace("From Monday 1 March: ", ""));
  });
}

test("a TV in full screen stays there when the page loads again", async ({ page }) => {
  await page.goto("/tv");
  await page.mouse.move(100, 100);
  await page.getByRole("button", { name: "Full screen" }).click();
  const inside = page.frameLocator("iframe");
  await expect(inside.locator("h1")).toBeVisible();
  await page.frames()[1]!.evaluate(() => location.reload());
  await expect(inside.locator("h1")).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await page.mouse.move(200, 200);
  await inside.getByRole("button", { name: "Leave full screen" }).click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.locator("h1")).toBeVisible();
});

test("an open page shows a new announcement and a changed jamaat", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  await page.unroute("**/api/times*");
  await page.route("**/api/times*", (route) => answer(route, ({ version }) => {
    // The tenth value of a day is the Asr Jama’ah.
    const days = timetable.map((day) => (day[0] === "2027-01-14" ? day.with(9, 14 * 60 + 20) : day));
    const notice = { id: 1, label: "Tonight", title: "Community dinner", body: "All are welcome.", tv: "", sky: "day", from: null, until: null };
    const plain = { ...notice, id: 2, label: "", title: "Weekend class" };
    return { version: version + 1, days, notices: [notice, plain], now: Date.parse("2027-01-14T11:10:00Z") };
  }, new URL("/api/times", page.url()).href));
  await page.clock.fastForward("10:00");
  await expect(page.locator("#below").getByRole("heading", { name: "Community dinner" })).toBeVisible();
  await expect(page.locator('.ja[data-i="3"]')).toHaveText("2:20");
  // A label is a dark patch on the picture, and there is none without words.
  await expect(page.locator(".strip span").first()).toBeVisible();
  await expect(page.locator(".strip span").last()).toBeHidden();
});

test("every page but the TV has the name at the top, and only Today has the logo, small beside it", async ({ page }) => {
  for (const path of ["/timetable", "/ramadan", "/no-such-page", "/tv", "/admin", "/"]) {
    await page.goto(path);
    await expect(page.locator(".name")).toHaveText(path === "/tv" ? [] : [path === "/admin" ? "UWAIS Foundation office" : "UWAIS Foundation"]);
    await expect(page.locator('img[src="/logo.svg"]:visible')).toHaveCount(path === "/" ? 1 : 0);
  }
  const logo = page.locator(".name img");
  expect(await logo.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect((await logo.boundingBox())!.height).toBeLessThanOrEqual(32);
  }
});

test("the picture of a shared link is there, and WhatsApp takes it", async ({ request }) => {
  for (const path of ["/", "/timetable", "/ramadan", "/tv"]) {
    const html = await (await request.get(path)).text();
    const picture = await request.get(/<meta property="og:image" content="(.*?)">/.exec(html)![1]!), file = await picture.body();
    expect(picture.headers()["content-type"]).toBe("image/png");
    // Its limit is 600 KB: developers.facebook.com/documentation/business-messaging/whatsapp/link-previews
    expect(file.length).toBeLessThan(600_000);
    expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([1200, 630]);
  }
});

test("no two things on a page have the same name", async ({ page }) => {
  for (const path of ["/", "/timetable", "/ramadan", "/tv", "/admin"]) {
    await page.goto(path);
    await page.waitForTimeout(500);
    const twice = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((e) => e.id).filter((id, i, all) => all.indexOf(id) !== i));
    expect(twice, path).toEqual([]);
  }
});

// Fingers that landed near the sun while scrolling used to move it, and the countdown with it.
test("the sun can’t be moved: the page always shows the present", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  const sun = await middle(page.locator("#disc"));
  for (const from of [sun, [sun[0] + 150, sun[1] + 20] as const, await middle(page.getByRole("columnheader", { name: "Asr" }))]) {
    await page.mouse.click(...from);
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + 150, from[1], { steps: 3 });
    await page.mouse.up();
  }
  await page.clock.runFor(2000);
  const [x, y] = await middle(page.locator("#disc"));
  expect(Math.hypot(x - sun[0], y - sun[1])).toBeLessThan(2);
  expect(await words(page)).toMatch(/^Dhuhr Jama’ah in 1\s?h 44\s?min \d\d\s?s$/);
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expect(page.locator("main").getByRole("button")).toHaveText(["Day before", "Day after"]);
});

/** How much of the sky has something passing through it, in pixels. */
const passing = (page: Page): Promise<number> => page.evaluate(() => {
  const { width, height } = document.querySelector<HTMLCanvasElement>("#alive")!;
  return document.querySelector<HTMLCanvasElement>("#alive")!.getContext("2d")!.getImageData(0, 0, width, height).data.filter((v, i) => i % 4 === 3 && v > 40).length;
});

// What passes, how often and where is in test/client/alive.test.ts.
for (const [name, time] of [["a shooting star falls", "2027-01-14T21:30:00Z"], ["birds or a plane come", "2027-01-14T11:00:00Z"]] as const) {
  test(`${name} soon after the page opens`, async ({ page }) => {
    await openAt(page, "/", time);
    let most = 0;
    for (let i = 0; i < 12; i++) {
      await page.clock.runFor(500);
      most = Math.max(most, await passing(page));
    }
    expect(most).toBeGreaterThan(20);
  });
}

test("the sky stands still for someone who asked for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openAt(page, "/", "2027-01-14T21:30:00Z");
  for (let i = 0; i < 6; i++) {
    await page.clock.runFor(1000);
    expect(await passing(page)).toBe(0);
  }
  await expect(page.locator("#twinkle")).toBeHidden();
});

/**
 * The sharpest straight edges in the sky, from top to bottom and from side to side, and the most that any spot changed
 * since the last look, in levels of brightness from 0 to 255.
 */
const lookAtClouds = (page: Page): Promise<{ upright: number; level: number; moved: number }> => page.evaluate(() => {
  const { width: w, height: h } = document.querySelector<HTMLCanvasElement>("#gl")!, copy = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const pen = copy.getContext("2d")!, kept = window as unknown as { lastSky?: Float32Array };
  pen.drawImage(document.querySelector<HTMLCanvasElement>("#gl")!, 0, 0);
  const { data } = pen.getImageData(0, 0, w, h), sky = Float32Array.from({ length: w * h }, (_, i) => (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!) / 3), before = kept.lastSky;
  kept.lastSky = sky;
  /** Across an edge the next pixel is `next` further on, and along it `along`. */
  const sharpest = (across: number, next: number, length: number, along: number): number => {
    let edge = 0;
    for (let n = 2; n < across - 3; n++) {
      for (let from = 0; from + 20 <= length; from += 10) {
        let step = 0;
        // From one pixel to the next, less what the slope on either side explains.
        for (let k = from; k < from + 20; k++) {
          const i = n * next + k * along;
          step += sky[i + next]! - sky[i]! - (sky[i + 3 * next]! - sky[i + next]! + sky[i]! - sky[i - 2 * next]!) / 4;
        }
        edge = Math.max(edge, Math.abs(step) / 20);
      }
    }
    return edge;
  };
  const upright = sharpest(w, 1, h, w), level = sharpest(h, w, w, 1);
  return { upright, level, moved: before ? sky.reduce((most, v, i) => Math.max(most, Math.abs(v - before[i]!)), 0) : 0 };
});

for (const path of ["/", "/tv"]) {
  test(`clouds without straight edges drift over ${path}`, async ({ page }) => {
    // Lets the test read what was painted.
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext as (kind: string, options?: object) => RenderingContext | null;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: object) {
        return real.call(this, kind, { ...options, preserveDrawingBuffer: true });
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await openAt(page, path, "2027-01-14T11:00:00Z");
    // Without a sky from the graphics chip the page shows a plain gradient, and nothing says so.
    await expect(page.locator("#gl")).toBeVisible();
    const smooth = async (): Promise<number> => {
      const { upright, level, moved } = await lookAtClouds(page);
      expect(upright).toBeLessThan(2);
      // Clouds are flat, so from top to bottom they change faster by themselves.
      expect(level).toBeLessThan(12);
      return moved;
    };
    await smooth();
    for (let second = 0; second < 20; second++) await page.clock.fastForward(1000);
    expect(await smooth()).toBeGreaterThan(8);
  });
}

test("nothing passes through the TV’s sky", async ({ page }) => {
  await openAt(page, "/tv", "2027-01-14T21:30:00Z");
  await expect(page.locator("#sky canvas")).toHaveCount(2);
  await expect(page.locator("#alive, #twinkle")).toHaveCount(0);
});

test("another day can be looked at, with a way back to today", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  const back = page.getByRole("button", { name: "Back to today" });
  await expect(back).toBeHidden();
  await page.getByRole("button", { name: "Day after" }).click();
  await page.getByRole("button", { name: "Day after" }).click();
  expect(await words(page)).toBe("Saturday 16 January");
  await expect(page).toHaveURL(/\?date=2027-01-16$/);
  // The time of day goes on there too: at 12:21, when Dhuhr begins on that day, the sun is halfway.
  expect((await sunAt(page)).x).toBeLessThan(0.45);
  await page.clock.fastForward("01:21:00");
  await expect(page.locator("#disc")).toHaveCSS("opacity", "1");
  await expect.poll(async () => (await sunAt(page)).x).toBeCloseTo(0.5, 1);
  await back.click();
  expect(await words(page)).toMatch(/^Dhuhr Jama’ah in 2\d\s?min /);
  await expect(page).toHaveURL(/\/$/);
  await expect(back).toBeHidden();
});

test("on a small phone another day’s times fit on the screen too, and the sun stays clear of the way back", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openAt(page, "/", "2027-06-16T11:00:00Z");
  await page.getByRole("button", { name: "Day after" }).click();
  const isha = (await page.locator('.ja[data-i="5"]').boundingBox())!;
  expect(isha.y + isha.height).toBeLessThanOrEqual(667);
  const sun = (await page.locator("#disc").boundingBox())!, back = (await page.getByRole("button", { name: "Back to today" }).boundingBox())!;
  expect(sun.y).toBeGreaterThan(back.y + back.height);
  // The sun's part of the sky used to lie over it and take the tap.
  await page.getByRole("button", { name: "Back to today" }).click();
  expect(await words(page)).toMatch(/^Dhuhr Jama’ah in /);
});

for (const [width, height] of [[320, 568], [360, 640], [375, 667], [384, 760], [390, 844], [430, 932], [600, 800]] as const) {
  test(`on a phone of ${width} by ${height} every prayer has a line in the sky, and nothing touches`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // Before Fajr, on a Friday before Jumu’ah, and after Isha has begun.
    for (const [time, on] of [["2027-01-14T01:00:00Z", 0], ["2027-01-15T11:00:00Z", 2], ["2027-01-15T18:30:00Z", 5]] as const) {
      if (page.url() === "about:blank") await openAt(page, "/", time);
      else await page.clock.fastForward(Date.parse(time) - (await page.evaluate(() => Date.now())));
      await expect(page.locator("#times .hd.on")).toHaveAttribute("data-i", String(on));
      await page.waitForTimeout(700);
      const seen = await page.evaluate(() => {
        const range = document.createRange(), box = (e: Element): DOMRect => (range.selectNodeContents(e), range.getBoundingClientRect());
        const cell = (kind: string, i: number): Element => document.querySelector(`#times .${kind}[data-i="${i}"]`)!;
        const mark = document.getElementById("pillar")!.getBoundingClientRect(), town = document.querySelector("#town")!.getBoundingClientRect();
        const lines = [0, 1, 2, 3, 4, 5].map((i) => {
          const [name, begins, jamaah] = ["hd", "be", "ja"].map((kind) => box(cell(kind, i))) as [DOMRect, DOMRect, DOMRect];
          const { top, bottom } = cell("hd", i).getBoundingClientRect();
          return { top, bottom, left: name.left, gaps: [begins.left - name.right, ...(i === 1 ? [] : [jamaah.left - begins.right])], ends: [begins.right, ...(i === 1 ? [] : [jamaah.right])] };
        });
        const words = [...document.querySelectorAll("#times .on")].map(box);
        return {
          lines, wide: innerWidth, sky: town.top - lines[5]!.bottom,
          titles: [...document.querySelectorAll("#times [role=rowheader]:not(.e)")].map((e) => box(e).right),
          around: Math.min(...words.flatMap((r) => [r.left - mark.left, mark.right - r.right, r.top - mark.top + 3, mark.bottom - r.bottom + 3])),
          whenLines: Math.round(document.getElementById("when")!.getBoundingClientRect().height / parseFloat(getComputedStyle(document.getElementById("when")!).lineHeight)),
          below: document.querySelector('#times .ja[data-i="5"]')!.getBoundingClientRect().bottom - innerHeight,
        };
      });
      seen.lines.slice(1).forEach(({ top }, i) => expect(top, "one under the other").toBeGreaterThan(seen.lines[i]!.bottom - 1));
      expect(Math.min(...seen.lines.flatMap(({ gaps }) => gaps)), "between a name and its times").toBeGreaterThan(12);
      for (const { ends } of seen.lines) ends.forEach((end, k) => expect(Math.abs(end - seen.titles[k]!), "under their titles").toBeLessThan(2));
      expect(Math.min(...seen.lines.map(({ left }) => left)), "clear of the edge").toBeGreaterThan(14);
      expect(seen.around, "inside the mark").toBeGreaterThan(0);
      expect(seen.below, "all on the first screen").toBeLessThanOrEqual(0);
      expect(seen.whenLines, "the line under the countdown").toBe(1);
      expect(seen.sky, "sky under the last line").toBeGreaterThan(8);
    }
  });
}

test("on a narrow phone the sun stays under the times when another day’s date needs one more line", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openAt(page, "/", "2027-08-02T12:10:00Z");
  const high = (): Promise<number> => page.locator(".day").evaluate((e) => e.getBoundingClientRect().height), before = await high();
  for (let day = 0; day < 3; day++) {
    // It settles after the day has changed.
    await expect.poll(async () => (await sunAt(page)).clear).toBeGreaterThan(8);
    await page.getByRole("button", { name: "Day after" }).click();
  }
  expect(await high(), "a date that needs more lines").toBeGreaterThan(before + 10);
});

test("on a phone the titles stand apart on a day without times, and under the button where there is no room beside it", async ({ page }) => {
  const words = (): Promise<{ left: number; right: number; top: number }[]> => page.locator("#times [role=rowheader]:not(.e)").evaluateAll((titles) => titles.map((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const { left, right, top } = range.getBoundingClientRect();
    return { left, right, top };
  }));
  await page.setViewportSize({ width: 390, height: 664 });
  await openAt(page, "/?date=2028-02-02", "2027-01-14T01:00:00Z");
  await expect(page.locator("#when")).toContainText("no times");
  const [begins, jamaah] = await words();
  expect(jamaah!.left - begins!.right).toBeGreaterThan(30);
  // A folded phone.
  await page.setViewportSize({ width: 280, height: 653 });
  const back = (await page.getByRole("button", { name: "Back to today" }).boundingBox())!;
  for (const { top } of await words()) expect(top).toBeGreaterThan(back.y + back.height);
});

test("on an unfolded phone the names of the rows stand inside the mark when that is on Fajr", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 844 });
  await openAt(page, "/", "2027-01-14T01:00:00Z");
  for (const width of [601, 700, 760]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(async () => Math.round((await page.locator("#pillar").boundingBox())!.width), `the mark at ${width}`).toBe(Math.round((width - 24) / 6));
    const room = await page.evaluate(() => {
      const mark = document.querySelector("#pillar")!.getBoundingClientRect(), words = document.createRange();
      return [...document.querySelectorAll("#times [role=rowheader]:not(.e)")].flatMap((name) => {
        words.selectNodeContents(name);
        const { left, right } = words.getBoundingClientRect();
        return [left - mark.left, mark.right - right];
      });
    });
    expect(Math.min(...room), `room at ${width}: ${room}`).toBeGreaterThan(2);
  }
});

test("the page moves on to a new day by itself", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  await page.clock.fastForward("24:00:00");
  await page.clock.runFor(3000);
  await expect(page.locator("#greg")).toHaveText("Friday 15 January");
  expect(await words(page)).toMatch(/^Jumu’ah in 1\s?h 4\d\s?min \d\d\s?s$/);
});

test("another day that was opened stays, until it is today", async ({ page }) => {
  await openAt(page, "/?date=2027-01-15", "2027-01-14T11:00:00Z");
  await page.clock.fastForward("10:00");
  expect(await words(page)).toBe("Friday 15 January");
  await page.clock.fastForward("24:00:00");
  await page.clock.runFor(3000);
  expect(await words(page)).toMatch(/^Jumu’ah in 1\s?h 3\d\s?min \d\d\s?s$/);
  await expect(page).toHaveURL(/\/$/);
});

test("the month moves on to a new day, and to a new month", async ({ page }) => {
  await openAt(page, "/timetable", "2027-01-30T20:00:00Z");
  const row = page.locator("#today-row");
  await expect(row).toContainText("Sat 30");
  await page.clock.fastForward("24:00:00");
  await expect(row).toContainText("Sun 31");
  await page.clock.fastForward("24:00:00");
  await expect(row).toContainText("Mon 1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("February 2027");
});

test("another day can be opened from the month", async ({ page }) => {
  await openAt(page, "/timetable?month=2027-03", "2027-01-14T11:00:00Z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("March 2027");
  await expect(page.locator(".day-row")).toHaveCount(31);
  await page.getByRole("link", { name: /^Sun 28/ }).click();
  await expect(page).toHaveURL(/date=2027-03-28/);
  await expect(page.locator("#greg")).toHaveText("Sunday 28 March");
  await expect(page.locator('.ja[data-i="2"]')).toHaveText("1:30");
});

test("months turn, stop at the ends of the timetable, and work with the back button", async ({ page }) => {
  await page.goto("/timetable?month=2027-11");
  const title = page.getByRole("heading", { level: 1 }), next = page.getByRole("button", { name: /Next/ });
  await next.click();
  await expect(title).toHaveText("December 2027");
  await expect(next).toBeDisabled();
  await page.goBack();
  await expect(title).toHaveText("November 2027");
});

/** Next year's January, with the times of this year's, for the tests about what opens in December. */
function addNextJanuary(): void {
  timetable.push(...timetable.filter(([date]) => date.startsWith("2027-01")).map(([date, ...times]): DayTuple => [date.replace("2027", "2028"), ...times]));
}

test("a month page that stays open lets visitors turn to next year from 1 December", async ({ page }) => {
  addNextJanuary();
  await openAt(page, "/timetable?month=2027-12", "2027-11-30T23:58:00Z");
  const next = page.locator("#mnext"), last = page.locator("#months [data-month]").last();
  await expect(next).toBeDisabled();
  await expect(last).toHaveAttribute("data-month", "2027-12");
  await page.clock.fastForward("05:00");
  await expect(last).toHaveAttribute("data-month", "2028-01");
  await next.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("January 2028");
  await expect(page.locator(".day-row")).toHaveCount(31);
});

test("the home page that stays open lets visitors turn to next year from 1 December", async ({ page }) => {
  addNextJanuary();
  await openAt(page, "/?date=2027-12-31", "2027-11-30T23:58:00Z");
  await expect(page.locator("#greg")).toHaveText("Friday 31 December");
  await expect(page.locator("#after")).toBeDisabled();
  await page.clock.fastForward("05:00");
  await page.locator("#after").click();
  await expect(page.locator("#greg")).toHaveText(/^Saturday 1 January/);
});

test("a link opens its month, also on a device whose date is wrong", async ({ page }) => {
  await openAt(page, "/timetable?month=2027-05", "2026-04-20T12:00:00Z", "2027-04-20T12:00:00Z");
  await page.clock.runFor(1000);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("May 2027");
  await expect(page.locator(".day-row")).toHaveCount(31);
});

test("a month can be picked from the row of months", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openAt(page, "/timetable", "2027-01-15T11:00:00Z");
  const title = page.getByRole("heading", { level: 1 }), months = page.locator("#months");
  // What a phone's Share button sends has to keep up with the month.
  const address = page.locator("link[rel=canonical]");
  await expect(address).toHaveAttribute("href", /\/timetable$/);
  // Every month, and Ramadan.
  await expect(months.locator("a")).toHaveCount(14);
  await months.getByRole("link", { name: "Oct" }).click();
  await expect(title).toHaveText("October 2027");
  await expect(page).toHaveURL(/month=2027-10$/);
  await expect(address).toHaveAttribute("href", page.url());
  const picked = months.locator("[aria-current]");
  await expect(picked).toHaveText("Oct");
  await expect(picked).toBeFocused();
  await expect(picked).toBeInViewport({ ratio: 1 });
  // Pressed again it is no new step, so that Back always leaves the month.
  await picked.click();
  await page.goBack();
  await expect(title).toHaveText("January 2027");
  await expect(address).toHaveAttribute("href", /\/timetable$/);
  await page.goForward();
  await expect(title).toHaveText("October 2027");
  await page.getByRole("button", { name: "Go to today" }).click();
  await expect(title).toHaveText("January 2027");
  await expect(page).toHaveURL(/\/timetable$/);
  await expect(page.locator("#today-row")).toBeInViewport({ ratio: 1 });
});

test("Ramadan has a calendar of its own among the months", async ({ page }) => {
  timetable = ramadanTimes(timetable);
  await page.setViewportSize({ width: 390, height: 800 });
  await openAt(page, "/timetable", "2027-01-15T11:00:00Z");
  const title = page.getByRole("heading", { level: 1 }), months = page.locator("#months"), picked = months.locator("[aria-current]");
  await months.getByRole("link", { name: "Ramadan" }).click();
  await expect(page).toHaveURL(/\/ramadan$/);
  await expect(title).toHaveText("Ramadan 1448");
  await expect(page.locator("#msub")).toHaveText("8 February to 8 March 2027, depending on the moon");
  await expect(picked).toHaveText("Ramadan");
  await expect(picked).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".day-row")).toHaveCount(30);
  await expect(page.locator(".fasting")).toHaveText(/^First fast, Monday 8 FebruarySuhoor ends6:06amIftar4:59pm$/);
  // It has no row for today yet.
  await expect(page.getByRole("button", { name: "Go to today" })).toBeHidden();
  await months.getByRole("link", { name: "Mar" }).click();
  await expect(title).toHaveText("March 2027");
  await page.goBack();
  await expect(title).toHaveText("Ramadan 1448");
  await page.getByRole("link", { name: /^13/ }).click();
  await expect(page.locator("#greg")).toHaveText("Saturday 20 February");
});

test("the top of the calendars keeps its sky in a browser that doesn’t know max(), min() and clamp()", async ({ page }) => {
  await page.route(/\.css/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/\b(max|min|clamp)\(/g, "unknown(") });
  });
  for (const [path, time, look] of [["/timetable", "2027-02-10T12:00:00Z", "day"], ["/ramadan", "2027-02-10T12:00:00Z", "day"], ["/ramadan", "2027-02-10T20:00:00Z", "night"]] as const) {
    await openAt(page, path, time);
    await expect(page.locator("html")).toHaveAttribute("data-look", look);
    await expect(page.locator(".mhead"), `${path} by ${look}`).toHaveCSS("background-image", /^linear-gradient/);
  }
});

test("new times have an outline for someone who has chosen their own colours", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  for (const path of ["/timetable?month=2027-02", "/ramadan"]) {
    await openAt(page, path, "2027-02-10T12:00:00Z");
    await expect(page.locator(".mt .new i:not(.vh)").first()).toHaveCSS("outline-style", "solid");
    await expect(page.locator(".pill").first()).toHaveCSS("outline-style", "solid");
  }
});

test("the Ramadan calendar starts on the day that the office has chosen", async ({ page }) => {
  firstFast = "2027-02-09";
  await openAt(page, "/ramadan", "2027-01-15T11:00:00Z");
  await expect(page.locator("#msub")).toHaveText("9 February to 9 March 2027, depending on the moon");
  await expect(page.locator(".day-row .hj").first()).toHaveText(/^Tue 9 Feb/);
  await expect(page.locator(".fasting p")).toHaveText("First fast, Tuesday 9 February");
});

test("a day of Ramadan opens from its date, on a phone and on a computer", async ({ page }) => {
  await openAt(page, "/ramadan", "2027-02-19T12:00:00Z");
  for (const [width, what] of [[1280, ".hj"], [1280, ".d b"], [390, ".d small"]] as const) {
    await page.setViewportSize({ width, height: 800 });
    const row = page.locator(".day-row").nth(14);
    await expect(row.getByRole("link")).toHaveAccessibleName(/^15 Mon 22 Feb$/);
    // Where a pointer lands, whichever element is on top there.
    await row.locator(what).scrollIntoViewIfNeeded();
    const [x, y] = await middle(row.locator(what));
    await page.mouse.click(x, y);
    await expect(page, `${what} at ${width} px`).toHaveURL(/\/\?date=2027-02-22$/);
    await page.goBack();
    await expect(page.locator(".day-row")).toHaveCount(30);
  }
  // On phones the row of today has only its number and this word.
  await expect(page.locator("#today-row small").first()).toHaveText("Today");
  await expect(page.locator("#today-row small").first()).toBeVisible();
  // On a computer a day that is over is paler, with its date.
  await page.setViewportSize({ width: 1280, height: 800 });
  const colors = (which: string) => page.locator(which).first().evaluate((row) => [...row.querySelectorAll(".d b, .hj")].map((e) => getComputedStyle(e).color));
  await expect.poll(async () => new Set(await colors(".day-row.past")).size).toBe(1);
  expect(await colors(".day-row.past")).not.toEqual(await colors("#today-row ~ .day-row"));
});

test.describe("on a phone", () => {
  // Only there does a browser enlarge text without the rest of the page.
  test.use({ isMobile: true });

  test("the times of a fast stay inside their dark lanes, however large the text is", async ({ page }) => {
    await openAt(page, "/ramadan", "2027-02-10T12:00:00Z");
    const about = page.locator(".fasting p"), usual = (await about.boundingBox())!.height;
    for (const [width, text] of [[390, "100%"], [390, "200%"], [320, "150%"], [260, "100%"]] as const) {
      await page.setViewportSize({ width, height: 800 });
      const outside = await page.evaluate((text) => {
        document.documentElement.style.setProperty("-webkit-text-size-adjust", text);
        const range = document.createRange();
        return [...document.querySelectorAll(".mt .fa")].flatMap((cell) => {
          const lane = cell.querySelector(".fast")!.getBoundingClientRect();
          return [...cell.querySelectorAll(".be, .ja > i:not(.vh)")].filter((time) => {
            range.selectNodeContents(time.lastChild!);
            const { left, right } = range.getBoundingClientRect();
            return left < lane.left || right > lane.right;
          }).map((time) => time.textContent);
        });
      }, text);
      expect(outside, `text at ${text} on ${width} px`).toEqual([]);
      if (text === "200%") expect((await about.boundingBox())!.height).toBeGreaterThan(1.5 * usual);
    }
  });
});

test("Ramadan shows the fast that is on, and from Isha the next one", async ({ page }) => {
  timetable = ramadanTimes(timetable);
  await page.setViewportSize({ width: 390, height: 800 });
  // Isha begins at 6:49 pm.
  await openAt(page, "/ramadan", "2027-02-19T18:48:30Z");
  const fast = page.locator(".fasting p"), row = page.locator("#today-row"), on = page.locator(".moons .gone");
  await expect(fast).toHaveText("Today, 12 Ramadan");
  await expect(on).toHaveCount(11);
  await page.clock.fastForward(40_000);
  await expect(fast).toHaveText("Tomorrow, 13 Ramadan");
  await expect(on).toHaveCount(12);
  await expect(row).toContainText("Fri 19 Feb");
  await page.clock.fastForward("06:00:00");
  await expect(fast).toHaveText("Today, 13 Ramadan");
  await expect(row).toContainText("Sat 20 Feb");
  await expect(row).not.toBeInViewport();
  await page.getByRole("button", { name: "Go to today" }).click();
  await expect(row).toBeInViewport({ ratio: 1 });
});

// The line above the times is at its longest before Ramadan, and on the evening before and the day of the 30th.
for (const time of ["2026-12-23T12:00:00Z", "2027-02-28T12:00:00Z", "2027-03-08T20:00:00Z", "2027-03-09T12:00:00Z"]) test(`nothing touches the times above the masjid in Ramadan, however wide the page is, on ${time.slice(0, 10)}`, async ({ page }) => {
  await openAt(page, "/ramadan", time);
  for (const width of [320, 360, 390, 430, 480, 600, 768, 960, 961, 1024, 1280, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    const touching = await page.evaluate(() => {
      const range = document.createRange(), over = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const words = [...document.querySelectorAll(".fasting p, .fasting dt, .fasting dd")].map((e) => (range.selectNodeContents(e), { text: e.textContent!, box: range.getBoundingClientRect() }));
      const moons = [...document.querySelectorAll(".moons circle")].map((e) => e.getBoundingClientRect());
      // The minaret is the highest of the town, and hardly wider than a digit, so nothing may reach down to it.
      const town = document.querySelector("#town")!, { height } = town.getBoundingClientRect(), bottom = town.getBoundingClientRect().bottom, scale = Math.max(town.clientWidth / 2200, height / 140);
      const top = bottom - 148 * scale;
      return [...words.filter(({ box }) => moons.some((moon) => over(box, moon))).map(({ text }) => `${text} is on a moon`),
        ...words.filter(({ box }) => box.bottom - box.height * 0.12 > top).map(({ text }) => `${text} is on the masjid`)];
    });
    expect.soft(touching, `${width} px`).toEqual([]);
  }
});

for (const path of ["/timetable", "/ramadan"]) test(`${path} is light while the sun is up, and dark from Maghrib`, async ({ page }) => {
  // Sunrise is at 8:19 and Maghrib at 4:11.
  await openAt(page, path, "2027-01-15T08:18:30Z");
  const html = page.locator("html"), paper = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await expect(html).toHaveAttribute("data-look", "night");
  // The server goes by the real time. By day it sends a light page, which then takes a moment to turn dark.
  const dark = "rgb(9, 15, 39)";
  await expect.poll(paper).toBe(dark);
  await page.clock.fastForward(60_000);
  await expect(html).toHaveAttribute("data-look", "day");
  await expect.poll(paper).not.toBe(dark);
  await page.clock.fastForward("07:51:00");
  await expect(html).toHaveAttribute("data-look", "day");
  await page.clock.fastForward(60_000);
  await expect(html).toHaveAttribute("data-look", "night");
  await expect.poll(paper).toBe(dark);
});

test("the month lists its new times in the same folding box on every screen", async ({ page }) => {
  await openAt(page, "/timetable?month=2027-10", "2027-01-15T11:00:00Z");
  const list = page.locator(".mnew"), title = list.getByText("New Jama’ah times on 5 days");
  await expect(page.locator(".mt .new")).toHaveCount(13);
  await expect(list.locator(".pill")).toHaveCount(13);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(list.locator(".pill").first()).toBeHidden();
    await title.click();
    await expect(list.locator(".pill").last()).toBeVisible();
    await title.click();
  }
  // Someone who opened it goes through the months with it open, also past one that has no new times.
  await title.click();
  const months = page.getByRole("navigation", { name: "Months" });
  await months.getByRole("link", { name: "Dec 2026" }).click();
  await expect(list).toHaveText("No Jama’ah changes this month" + "Next: Fri 15 Jan Asr 2:45");
  await months.getByRole("link", { name: "Aug" }).click();
  await expect(list.getByRole("columnheader")).toHaveText(["Date", "Fajr", "Asr", "Isha"]);
  await expect(list.getByRole("row", { name: "Fri 20" }).getByRole("cell")).toHaveText(["5:00", "6:30", "no change"]);
});

test("the list of new times stays open when changed times arrive", async ({ page }) => {
  await openAt(page, "/timetable?month=2027-01", "2027-01-15T11:00:00Z");
  // The page says which times it has. Without that, the server sends all of them. The twelfth value of a day is the Isha Jama’ah.
  await page.route("**/api/times*", (route) => answer(route, async (times) => ({
    version: times.version + 1, now: await page.evaluate(() => Date.now()),
    days: timetable.map((day) => (day[0] === "2027-01-20" ? (day.with(11, (day[11] as number) + 15) as DayTuple) : day)),
  }), new URL("/api/times", page.url()).href));
  const list = page.locator(".mnew");
  await list.getByText("New Jama’ah times on 2 days").click();
  await page.clock.runFor(10 * 60_000);
  // Isha is new on the 20th, and back to what it was on the 21st.
  await expect(list.locator("summary")).toHaveText("New Jama’ah times on 4 days");
  await expect(list.locator(".pill").last()).toBeVisible();
});

test("the list of new times stands in straight columns, however wide the page is", async ({ page }) => {
  await openAt(page, "/timetable?month=2027-04", "2027-01-15T11:00:00Z");
  const title = page.locator(".mnew summary");
  await title.focus();
  await page.keyboard.press("Enter");
  for (const width of [300, 320, 360, 390, 600, 960, 961, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const crooked = await page.evaluate(() => {
      const box = (e: Element): DOMRect => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return range.getBoundingClientRect();
      };
      const [head, ...lines] = [...document.querySelectorAll<HTMLTableRowElement>(".mnew tr")], middle = (r: DOMRect): number => r.left + r.width / 2;
      return lines.flatMap((line) => [...line.cells].slice(1).flatMap((cell, n) => {
        const pill = cell.querySelector(".pill"), at = pill?.getBoundingClientRect();
        if (!pill || !at) return [];
        const before = n ? cell.previousElementSibling!.getBoundingClientRect().right : box(line.cells[0]!.querySelector("b")!).right;
        const wrong = [
          Math.abs(middle(at) - middle(box(head!.cells[n + 1]!))) > 1 && "not under its name",
          box(pill).width > at.width && "wider than its patch",
          at.left < before + 1 && "touches what stands before it",
          Math.abs(line.offsetHeight - lines[0]!.offsetHeight) > 1 && "in a line of another height",
        ];
        return wrong.filter((w) => w).map((w) => `${line.cells[0]!.textContent} ${pill.textContent}: ${w}`);
      }));
    });
    expect(crooked, `${width} px`).toEqual([]);
    const ring = await title.evaluate((e) => {
      const { outlineStyle, outlineOffset, outlineWidth } = getComputedStyle(e), names = document.querySelector(".mnew thead th")!.getBoundingClientRect();
      return { outlineStyle, over: e.getBoundingClientRect().bottom + parseFloat(outlineOffset) + parseFloat(outlineWidth) - names.top };
    });
    expect(ring.outlineStyle, `${width} px`).toBe("solid");
    expect(ring.over, `the ring over the names at ${width} px`).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width} px`).toBe(true);
  }
});

const CONTACT = { address: "12 Example Road, Example Town, Leicester LE5 0AA", phone: "0116 496 0000", email: "office@example.org" };
/** As long as /admin lets an address be. */
const LONG = "UNIT 12 EXAMPLE BUSINESS PARK, ".repeat(7).slice(0, 200).trim();

/** Opens the month page in the evening on a phone, with the mosque's details as the office can add them, and visits every month. */
async function everyMonth(page: Page, site: object, visit: (month: string) => Promise<void>): Promise<void> {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.route("**/timetable", async (route) => {
    const response = await route.fetch(), html = await response.text();
    await route.fulfill({ response, body: html.replace(/(?<=<script type="application\/json" id="data">).*?(?=<\/script>)/s, (data) => {
      const payload = JSON.parse(data);
      return JSON.stringify({ ...payload, days: timetable, site: { ...payload.site, ...site } }).replace(/</g, "\\u003c");
    }) });
  });
  await openAt(page, "/timetable", "2027-01-15T20:00:00Z");
  const months = await page.locator("#months [data-month]").evaluateAll((links) => links.map((a) => (a as HTMLElement).dataset.month!));
  expect(months).toHaveLength(13);
  for (const month of months) {
    await page.locator(`#months [data-month="${month}"]`).click();
    await expect(page.locator(`#months [data-month="${month}"]`)).toHaveAttribute("aria-current", "true");
    await visit(month);
  }
}

/** The words of the sheet that touch each other or stand at its edge, while the page is as it is printed. */
const crowded = (page: Page): Promise<{ words: number; wrong: string[] }> => page.evaluate(() => {
  const mm = 96 / 25.4, sheet = document.querySelector(".sheet")!, { left: x, top: y, width } = sheet.getBoundingClientRect(), parts = [];
  const walk = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!node.textContent!.trim()) continue;
    range.selectNodeContents(node);
    const line = parseFloat(getComputedStyle(node.parentElement!).fontSize) * (node.parentElement instanceof SVGElement ? mm : 1);
    for (const r of range.getClientRects()) {
      // The box of a line is taller than its letters.
      const spare = Math.max(0, (r.height - line * 0.72) / 2);
      parts.push({ text: node.textContent!.trim(), left: r.left - x, right: r.right - x, top: r.top - y + spare, bottom: r.bottom - y - spare });
    }
  }
  const outside = parts.filter((a) => a.left < 9 * mm || a.right > width - 9 * mm || a.top < 9 * mm || a.bottom > (297 - 13) * mm).map((a) => `${a.text} is at the edge`);
  const touching = parts.flatMap((a, n) => parts.slice(n + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.text} touches ${b.text}`));
  return { words: parts.length, wrong: [...outside, ...touching] };
});

/** How many pages the printer would use, and the size of the first in points. */
async function printed(page: Page): Promise<{ pages: number; size: number[] }> {
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  const [, , w, h] = pdf.match(/\/MediaBox\s*\[([^\]]*)\]/)![1]!.trim().split(/\s+/).map(Number);
  return { pages: pdf.match(/\/Type\s*\/Page\b/g)!.length, size: [Math.round(w!), Math.round(h!)] };
}

for (const [name, change, site] of [
  ["with the times as they are", (days: DayTuple[]) => days, {}],
  ["with the mosque’s address", (days: DayTuple[]) => days, CONTACT],
  // This name once reached the year of December 2026, which is larger there. With an address on it, it is not.
  ["with a long name", (days: DayTuple[]) => days, { name: "Uwais Foundation Leicester" }],
  ["with a long name in capitals", (days: DayTuple[]) => days, { name: "MUHAMMADI COMMUNITY FOUNDATION" }],
  // Seven lines, the most that keep their size.
  ["with a long address", (days: DayTuple[]) => days, { ...CONTACT, address: LONG }],
  // As long as /admin lets them be. The name once reached the sun of the summer, and the address the last day of October 2027.
  ["with the longest name and address", (days: DayTuple[]) => days, {
    name: "Uwais Foundation Community Centre and Mosque of Example Town", address: LONG, phone: "0116 496 0000 or 07700 900000 (evenings)", email: `${"office".repeat(17)}@example.org.uk`,
  }],
  // The eighth value of a day is the Fajr Jama’ah.
  ["with a Fajr Jama’ah that moves every day", (days: DayTuple[]) => days.map((day, n) => day.with(7, (day[7] as number) - (n % 2) * 5) as DayTuple), CONTACT],
  // Short months have a larger picture. Each of these was once too wide, or had words on top of each other.
  ["with ten days of each month", (days: DayTuple[]) => days.filter(([date]) => +date.slice(8) <= 10 || date < "2027"), {}],
  ["with sixteen days of each month", (days: DayTuple[]) => days.filter(([date]) => +date.slice(8) <= 16 || date < "2027"), {}],
] as const) {
  test(`every month prints as one sheet of A4, ${name}`, async ({ page }) => {
    timetable = change(timetable);
    await everyMonth(page, site, async (month) => {
      expect(await printed(page), month).toEqual({ pages: 1, size: [595, 842] });
    });
  });

  test(`no words touch each other or the edge of the sheet, ${name}`, async ({ page }) => {
    timetable = change(timetable);
    await everyMonth(page, site, async (month) => {
      await page.emulateMedia({ media: "print" });
      const wrong = await crowded(page);
      expect(wrong.words, month).toBeGreaterThan(100);
      expect.soft(wrong.wrong, month).toEqual([]);
      await page.emulateMedia({ media: null });
    });
  });
}

test("no line shows through the printed lanes between two days", async ({ page }) => {
  await everyMonth(page, {}, async (month) => {
    await page.emulateMedia({ media: "print" });
    const { lanes, open } = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".sheet tbody tr:not(.p-clocks)")].map((row) => [...row.querySelectorAll(".p-l")]);
      const gaps = rows.flatMap((row, n) => row.flatMap((lane, i) =>
        lane.classList.contains("p-e") ? [] : [{ line: `${n + 1}, lane ${i + 1}`, gap: rows[n + 1]![i]!.getBoundingClientRect().top - lane.getBoundingClientRect().bottom }]));
      return { lanes: gaps.length, open: gaps.filter(({ gap }) => gap > 0.05) };
    });
    expect(lanes, month).toBeGreaterThan(40);
    expect.soft(open, month).toEqual([]);
    await page.emulateMedia({ media: null });
  });
});

test("the browser’s own print menu prints the sheet, and only on paper", async ({ page }) => {
  await openAt(page, "/timetable?month=2027-04", "2027-01-15T20:00:00Z");
  await expect(page.locator("#paper")).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".p-month")).toHaveText("April 2027");
  await expect(page.locator(".p-new")).toHaveCount(15);
  await expect(page.locator(".p-foot")).toContainText("127.0.0.1");
  for (const web of ["main", "footer"]) await expect(page.locator(web)).toBeHidden();
  await expect(page.locator(".sheet")).toHaveCSS("print-color-adjust", "exact");
});

test("without a script, the month page is printed inside the paper’s margins, light even at night", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false }), page = await context.newPage();
  await page.route("**/timetable?*", async (route) => {
    const response = await route.fetch(), month = new URL(route.request().url()).searchParams.get("month")!;
    // Without a script, the table is the server's. This one has the same days whatever the date is, and none of them is today.
    const table = monthBody(new Timetable({ days: timetable }), toMs(month + "-01"), 0, 0);
    const contact = `<p class="contact"><span>${CONTACT.address}</span><a href="tel:0">${CONTACT.phone}</a><a href="mailto:0">${CONTACT.email}</a></p>`;
    const html = (await response.text()).replace(/data-look="\w+"/, 'data-look="night"').replace(/(?<=<footer>.*?<\/b>)/s, contact);
    const body = html.replace(/(?<=<div class="mbody" id="mbody">).*?(?=<\/div>\s*<\/main>)/s, () => table);
    expect(body).toContain(table);
    await route.fulfill({ response, body });
  });
  await page.goto("http://127.0.0.1:8787/timetable?month=2027-03");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#mt")).toBeVisible();
  await expect(page.locator("#paper")).toBeHidden();
  await expect(page.locator(".mt .lane").first()).toHaveCSS("background-color", "rgb(230, 237, 245)");
  // The list of new times can’t be opened on paper.
  await expect(page.locator(".mnew")).toBeHidden();
  await expect(page.locator(".mt")).toHaveCSS("print-color-adjust", "exact");
  await expect(page.locator(".mnav")).toBeHidden();
  await expect(page.locator(".contact a")).toHaveCount(2);
  // The months with the most changes, and May, where the Hijri dates are the longest.
  for (const month of ["2027-03", "2027-04", "2027-10", "2027-05"]) {
    await page.goto(`http://127.0.0.1:8787/timetable?month=${month}`);
    expect((await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g), month).toHaveLength(1);
  }
  // As wide as the paper is between its margins.
  await page.setViewportSize({ width: 710, height: 1000 });
  const room = await page.evaluate(() => [...document.querySelectorAll("#mt tbody tr")].map((row) => {
    const range = document.createRange();
    range.selectNodeContents(row.querySelector(".hj")!);
    return row.querySelector(".be")!.getBoundingClientRect().left - range.getBoundingClientRect().right;
  }));
  expect(room, "the days of May, as the page was sent").toHaveLength(31);
  expect(Math.min(...room)).toBeGreaterThan(4);
  await context.close();
});

for (const [name, site] of [
  ["as it is", {}],
  ["with the mosque’s address", CONTACT],
  ["with a long name and a long address", { ...CONTACT, name: "MUHAMMADI COMMUNITY FOUNDATION", address: LONG }],
] as const) {
  test(`Ramadan prints as one sheet of A4, ${name}`, async ({ page }) => {
    timetable = ramadanTimes(timetable);
    await page.route("**/ramadan", async (route) => {
      const response = await route.fetch(), html = await response.text();
      await route.fulfill({ response, body: html.replace(/(?<=<script type="application\/json" id="data">).*?(?=<\/script>)/s, (data) => {
        const payload = JSON.parse(data);
        return JSON.stringify({ ...payload, days: timetable, site: { ...payload.site, ramadan: "", ...site } }).replace(/</g, "\\u003c");
      }) });
    });
    await page.setViewportSize({ width: 390, height: 800 });
    await openAt(page, "/ramadan", "2027-01-15T20:00:00Z");
    expect(await printed(page)).toEqual({ pages: 1, size: [595, 842] });
    await page.emulateMedia({ media: "print" });
    for (const web of ["main", "footer"]) await expect(page.locator(web)).toBeHidden();
    await expect(page.locator(".p-month")).toHaveText("Ramadan 1448");
    const { words, wrong } = await crowded(page);
    expect(words).toBeGreaterThan(300);
    expect(wrong).toEqual([]);
    // Nor do words stand on the moons, or outside the lane of their time.
    const { over, open, lanes, outside } = await page.evaluate(() => {
      const box = (e: Element | Range): DOMRect => e.getBoundingClientRect(), range = document.createRange();
      const words = [...document.querySelectorAll(".p-month, .p-hijri, .p-name")].map((e) => (range.selectNodeContents(e), { text: e.textContent!, ...box(range).toJSON() as DOMRect }));
      const moons = [...document.querySelectorAll(".p-moons circle")].map(box);
      const rows = [...document.querySelectorAll(".sheet tbody tr:not(.p-eid)")].map((row) => [...row.querySelectorAll(".p-fast .p-l")].map(box));
      return {
        lanes: rows.map((row) => row.length),
        outside: [...document.querySelectorAll(".sheet tbody .p-fast")].filter((cell) => {
          range.selectNodeContents(cell.querySelector("span")!);
          const lane = cell.querySelector(".p-l"), time = box(range);
          return !lane || time.left < box(lane).left || time.right > box(lane).right;
        }).map((cell) => cell.textContent),
        over: words.filter((a) => moons.some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).map(({ text }) => text),
        open: rows.slice(1).flatMap((row, n) => row.map((lane, i) => lane.top - rows[n]![i]!.bottom)).filter((gap) => gap > 0),
      };
    });
    expect(over).toEqual([]);
    expect(lanes, "the dark lanes in each row").toEqual(Array(30).fill(2));
    expect(outside).toEqual([]);
    expect(open).toEqual([]);
  });
}

test("without a script, Ramadan is printed on one page too, light even at night", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false }), page = await context.newPage();
  const table = new Timetable({ days: ramadanTimes(timetable) }), before = toMs("2027-01-15");
  await page.route("**/ramadan", async (route) => {
    const response = await route.fetch(), html = (await response.text()).replace(/data-look="\w+"/, 'data-look="night"');
    const contact = `<p class="contact"><span>${CONTACT.address}</span><a href="tel:0">${CONTACT.phone}</a><a href="mailto:0">${CONTACT.email}</a></p>`;
    const body = html.replace(/(?<=<footer>.*?<\/b>)/s, contact).replace(/(?<=<div class="mbody" id="mbody">).*?(?=<\/div>\s*<\/main>)/s, () => ramadanBody(table, ramadanOf(table, before, ""), before));
    await route.fulfill({ response, body });
  });
  await page.goto("http://127.0.0.1:8787/ramadan");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#mt .day-row")).toHaveCount(30);
  for (const hidden of ["#paper", ".moons", ".fasting", ".mnav"]) await expect(page.locator(hidden)).toBeHidden();
  await expect(page.locator(".eid")).toBeVisible();
  await expect(page.locator(".lane.fast").first()).toHaveCSS("background-color", "rgb(25, 57, 111)");
  expect((await printed(page)).pages).toBe(1);
  await context.close();
});

test("the home page prints black on white, with the name of the mosque", async ({ page }) => {
  // The land is dark at night, and must not be printed under black text.
  await openAt(page, "/", "2027-01-15T20:00:00Z");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".times").first()).toHaveCSS("print-color-adjust", "economy");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  // The name at the top is printed on the dark sky.
  await expect(page.locator("footer b")).toBeVisible();
  await expect(page.locator("footer b")).toHaveCSS("color", "rgb(0, 0, 0)");
  const left = (selector: string): Promise<number> => page.locator(selector).first().evaluate((e) => e.getBoundingClientRect().left);
  for (const name of [".name", "footer b"]) expect(Math.abs((await left(name)) - (await left("h1"))), name).toBeLessThan(2);
});

for (const [name, path, time] of [["the month", "/timetable?month=2027-10", "2027-10-31T11:00:00Z"], ["Ramadan", "/ramadan", "2027-02-10T12:00:00Z"]] as const) test(`no two times of ${name} touch each other, however wide the page is`, async ({ page }) => {
  timetable = ramadanTimes(timetable);
  await openAt(page, path, time);
  for (const width of [320, 390, 480, 600, 768, 874, 960, 961, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const touching = await page.evaluate(() => [...document.querySelectorAll(".mt tr")].flatMap((row) => {
      const parts = [...row.querySelectorAll(".wd, .d b, .d > i, .d small, .hj, .be, .ja > i:not(.vh), thead em, thead small > *")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().width > 1).map((e) => {
        const range = document.createRange();
        // What is said to screen readers only comes first.
        range.selectNodeContents(e.lastChild!);
        // A gold patch reaches further than its text.
        const { left, right, top, bottom } = (e.closest(".new") ? e : range).getBoundingClientRect();
        return { text: e.textContent, left, right, top, bottom };
      });
      return parts.flatMap((a, n) => parts.slice(n + 1).filter((b) => a.left < b.right + 1 && b.left < a.right + 1 && a.top < b.bottom - 4 && b.top < a.bottom - 4).map((b) => `${a.text} and ${b.text}`));
    }));
    expect(touching, `${width} px`).toEqual([]);
  }
});

for (const width of [320, 390, 768, 1024, 1280, 1920]) {
  test(`nothing runs off the side at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", "/timetable", "/ramadan", "/tv", "/nothing-here"]) {
      await page.goto(path);
      const over = await page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        return [...document.querySelectorAll("h1, h1 span, p, b, a, button, .c, h2, h3")]
          // The row of months moves sideways.
          .filter((e) => e.getClientRects().length && !e.closest(".vh, .tvbar, .months"))
          .filter((e) => e.getBoundingClientRect().right > wide + 1 || e.getBoundingClientRect().left < -1)
          .map((e) => `${e.tagName}#${e.id} ${e.textContent?.slice(0, 30)}`);
      });
      expect(over, path).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), path).toBe(true);
    }
  });
}

test("the bottom of the page has two icons, which say what they are to screen readers", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  const install = page.getByRole("button", { name: "Install the app" });
  // Until the browser offers to install the site, there is nothing to press.
  await expect(install).toBeHidden();
  await page.evaluate(() => dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: () => (document.title = "asked") })));
  await expect(install).toBeVisible();
  await expect(page.locator(".links")).toHaveText("");
  await install.click();
  await expect(page).toHaveTitle("asked");
  await expect(install).toBeHidden();
  await page.getByRole("link", { name: "TV screen" }).click();
  await expect(page).toHaveURL(/\/tv$/);
});

const VIEW_MORE = "Tap View More, then Add to Home Screen.", SCROLL_DOWN = "Scroll down and tap Add to Home Screen.";
for (const [name, agent, ...steps] of [
  ["Safari 27 on an iPhone", "(iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1", "Tap the three lines to the left of the web address.", "In the menu, tap Share.", VIEW_MORE],
  ["Safari 26 on an iPhone", "(iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1", "Tap the three dots by the web address, unless you can already see Safari’s own Share button.", "In the menu, tap Share.", VIEW_MORE],
  ["Safari 18 on an iPhone", "(iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", "Tap Safari’s own Share button.", SCROLL_DOWN],
  ["Safari 27 on an iPad", "(Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15", "Tap Safari’s own Share button.", VIEW_MORE],
  ["Chrome on an iPhone", "(iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1", "Tap your browser’s own Share button.", SCROLL_DOWN],
] as const) {
  test(`the install icon says what to tap: ${name}`, async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL, userAgent: `Mozilla/5.0 ${agent}`, viewport: { width: 390, height: 664 } });
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: false }));
    await page.goto("/");
    const icon = page.getByRole("button", { name: "Install the app" }), card = page.getByRole("dialog", { name: "Add this to your home screen" });
    await icon.click();
    await expect(card.getByRole("listitem")).toHaveText(steps);
    await card.getByRole("button", { name: "Done" }).click();
    await expect(card).toHaveCount(0);
    // A tap on the words leaves the card open, and one beside it closes it.
    await icon.click();
    await card.getByRole("heading").click();
    await expect(card).toBeInViewport({ ratio: 1 });
    await page.mouse.click(195, 20);
    await expect(card).toHaveCount(0);
    await page.close();
  });
}

test("once the site is on an iPhone's home screen, it no longer offers to install itself", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  await expect(page.getByRole("link", { name: "TV screen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Install the app" })).toBeHidden();
});

/* ---------- sharing ---------- */

const PHONE = { hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } };

test.describe("on a phone", () => {
  test.use(PHONE);

  test("the Share button hands the phone the address of the site", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: async (data: object) => void (document.title = JSON.stringify(data)) }));
    await openAt(page, "/?date=2027-01-20", "2027-01-14T11:00:00Z");
    // Upright phones have the way back to today in its place, but an unfolded one has room for both.
    await page.setViewportSize({ width: 700, height: 780 });
    const share = page.getByRole("button", { name: "Share" }), { origin } = new URL(page.url());
    await share.click();
    // Another day than today is still the plain home page.
    await expect(page).toHaveTitle(JSON.stringify({ url: `${origin}/` }));
  });

  test("the Share button copies the address where there is no share menu", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(() => delete (Navigator.prototype as { share?: unknown }).share);
    await openAt(page, "/", "2027-01-14T11:00:00Z");
    await page.getByRole("button", { name: "Share" }).click();
    await expect(page.getByText("Link copied")).toBeInViewport();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await page.evaluate(() => `${location.origin}/`));
  });

  test("the Share button says nothing when its menu is closed again", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: async () => { throw new DOMException("", "AbortError"); } }));
    await openAt(page, "/", "2027-01-14T11:00:00Z");
    await page.getByRole("button", { name: "Share" }).click();
    await page.clock.runFor(1000);
    await expect(page.locator(".said")).toHaveCount(0);
  });

  test("a second tap while the share menu opens copies nothing", async ({ page }) => {
    // Like a browser whose menu stays open: https://www.w3.org/TR/web-share/#share-method
    await page.addInitScript(() => {
      let taps = 0;
      Object.defineProperty(navigator, "share", { value: () => {
        document.title = `${++taps} taps`;
        return taps > 1 ? Promise.reject(new DOMException("", "InvalidStateError")) : new Promise(() => {});
      } });
    });
    await openAt(page, "/", "2027-01-14T11:00:00Z");
    const share = page.getByRole("button", { name: "Share" });
    await share.click();
    await share.click();
    await expect(page).toHaveTitle("2 taps");
    await page.clock.runFor(1000);
    await expect(page.locator(".said")).toHaveCount(0);
  });

  test("on a phone held sideways the Share button takes no room from the times", async ({ page }) => {
    await openAt(page, "/", "2027-01-14T11:00:00Z");
    const share = page.locator("#share"), top = async () => (await page.locator("#times").boundingBox())!.y;
    for (const [width, height] of [[667, 375], [844, 390], [932, 430]] as const) {
      await page.setViewportSize({ width, height });
      await expect(share).toBeInViewport({ ratio: 1 });
      const withIt = await top();
      await share.evaluate((e) => (e.hidden = true));
      expect(await top(), `${width} px`).toBe(withIt);
      await share.evaluate((e) => (e.hidden = false));
    }
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator("#times .be").first()).toBeInViewport({ ratio: 1 });
    // Another day has the way back in its place.
    for (const [width, height] of [[780, 360], [844, 390]] as const) {
      await page.setViewportSize({ width, height });
      const today = await top(), back = page.getByRole("button", { name: "Back to today" });
      await page.getByRole("button", { name: "Day after" }).click();
      await expect(back).toBeInViewport({ ratio: 1 });
      expect(await top(), `${width} px, another day`).toBe(today);
      const box = (await back.boundingBox())!, before = (await page.locator("#before").boundingBox())!;
      expect(box.height, "on one line").toBe(44);
      expect(box.x + box.width, `${width} px`).toBeLessThan(before.x);
      await back.click();
      await expect(back).toBeHidden();
    }
  });

  test("on a phone held sideways the Share button keeps its size beside the longest lines", async ({ page }) => {
    await openAt(page, "/", "2027-01-15T10:00:00Z");
    const share = page.getByRole("button", { name: "Share" }), before = page.locator("#before");
    for (const [time, line] of [["2027-01-15T10:00:00Z", /Jumu’ah 12:45 pm$/], ["2027-01-15T21:00:00Z", / am tomorrow, /]] as const) {
      await page.clock.fastForward(Date.parse(time) - (await page.evaluate(() => Date.now())) + 5000);
      await expect(page.locator("#when")).toHaveText(line);
      await page.setViewportSize({ width: 932, height: 430 });
      const { width: usual } = (await share.boundingBox())!;
      for (const [width, height] of [[761, 360], [780, 360], [812, 375]] as const) {
        await page.setViewportSize({ width, height });
        const box = (await share.boundingBox())!;
        expect(box.width, `${width} px`).toBeCloseTo(usual, 0);
        expect(box.x + box.width, `${width} px`).toBeLessThan((await before.boundingBox())!.x);
      }
    }
  });

  test("the Share button stands under the countdown, beside the titles of the columns, and the way back to today in its place", async ({ page }) => {
    await openAt(page, "/", "2027-06-21T12:00:00Z");
    const share = page.getByRole("button", { name: "Share" }), back = page.getByRole("button", { name: "Back to today" });
    for (const [width, height] of [[320, 568], [320, 900], [344, 882], [360, 640], [390, 664], [390, 780], [430, 932], [600, 800]] as const) {
      await page.setViewportSize({ width, height });
      const fits = async (button: Locator): Promise<void> => {
        await expect(button).toBeInViewport({ ratio: 1 });
        const [when, fajr, box] = await Promise.all([page.locator("#when"), page.locator('.hd[data-i="0"] span'), button].map(async (e) => (await e.boundingBox())!));
        expect(box!.y, `${width} px, under the countdown`).toBeGreaterThanOrEqual(when!.y + when!.height);
        // The words and not their column, which is as wide as the longest time.
        const words = await page.locator("#times [role=rowheader]").nth(1).evaluate((e) => { const range = document.createRange(); range.selectNodeContents(e); return range.getBoundingClientRect().left; });
        expect(words - box!.x - box!.width, `${width} px, beside the title`).toBeGreaterThan(4);
        expect(box!.y + box!.height, `${width} px, over the names`).toBeLessThan(fajr!.y + 1);
      };
      await expect(back).toBeHidden();
      await fits(share);
      await page.getByRole("button", { name: "Day before" }).click();
      await fits(back);
      await expect(share).toBeHidden();
      await back.click();
    }
  });
});

test("computers and the TV have no Share button", async ({ page }) => {
  for (const path of ["/", "/timetable", "/ramadan", "/tv"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
  }
});
