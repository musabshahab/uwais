import { expect, test, type Page } from "@playwright/test";

/* These read the timetable in the local database: run `npm run load -- seed/2026-12.csv seed/2027.csv` first.
   The browser is set to Tokyo (playwright.config.ts), so any time that ignored the UK clock would show. */

/** Opens a page at a moment, with a server that agrees what time it is. */
async function openAt(page: Page, path: string, time: string, serverTime = time): Promise<void> {
  await page.clock.install({ time: new Date(time) });
  const ahead = Date.parse(serverTime) - Date.parse(time);
  await page.route("**/api/times*", async (route) => {
    const now = (await page.evaluate(() => Date.now())) + ahead;
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), now } });
  });
  const answered = page.waitForResponse("**/api/times*");
  await page.goto(path);
  await answered;
  await page.clock.runFor(1000);
}

const words = (page: Page): Promise<string> => page.locator("h1").innerText().then((t) => t.replace(/\s+/g, " "));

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
  await page.route("**/api/times*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), now: Date.parse("2027-01-14T16:06:00Z") } });
  });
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

for (const [width, height] of [[1920, 1080], [1280, 720], [1080, 1920]] as const) {
  test(`every line along the bottom of a ${width} by ${height} TV fits`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // The clocks change that week, so every jamaat does.
    await openAt(page, "/tv", "2027-03-23T11:00:00Z");
    const ticker = page.locator("#ticker"), seen = new Set<string>();
    for (let n = 0; n < 12; n++) {
      seen.add(await ticker.innerText());
      expect(await ticker.evaluate((e) => e.scrollWidth <= e.clientWidth), await ticker.innerText()).toBe(true);
      // One line fades out before the next is written.
      for (const wait of [11_000, 1000]) await page.clock.fastForward(wait);
    }
    const all = [...seen].join("; ");
    for (const change of ["Fajr", "Dhuhr", "Asr", "Isha"]) expect(all).toMatch(new RegExp(`From Sunday 28 March: [^;]*${change} Jama’ah`));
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
  await page.route("**/api/times*", async (route) => {
    const news = await (await route.fetch({ url: route.request().url().replace(/\?.*/, "") })).json();
    // The tenth value of a day is the Asr Jama’ah.
    for (const day of news.days) if (day[0] === "2027-01-14") day[9] = 14 * 60 + 20;
    const notice = { id: 1, label: "Tonight", title: "Community dinner", body: "All are welcome.", tv: "", sky: "day", from: null, until: null };
    const plain = { ...notice, id: 2, label: "", title: "Weekend class" };
    await route.fulfill({ json: { ...news, version: news.version + 1, notices: [notice, plain], now: Date.parse("2027-01-14T11:10:00Z") } });
  });
  await page.clock.fastForward("10:00");
  await expect(page.locator("#below").getByRole("heading", { name: "Community dinner" })).toBeVisible();
  await expect(page.locator('.ja[data-i="3"]')).toHaveText("2:20");
  // A label is a dark patch on the picture, and there is none without words.
  await expect(page.locator(".strip span").first()).toBeVisible();
  await expect(page.locator(".strip span").last()).toBeHidden();
});

test("the logo and the name are on every page, and clear of the words on the TV", async ({ page }) => {
  for (const path of ["/", "/timetable", "/no-such-page", "/tv"]) {
    await page.goto(path);
    const brand = page.locator(path === "/tv" ? ".brand" : ".name");
    await expect(brand).toHaveText("UWAIS Foundation");
    expect(await brand.locator("img").evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
  }
  // The widest headline, and the widest clock.
  for (const time of ["2027-01-14T16:11:00Z", "2027-01-14T12:35:00Z"]) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openAt(page, "/tv", time);
    const [brand, clock, what] = await Promise.all([".brand", "#clock", "#what"].map((sel) => page.locator(sel).evaluate((e) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      return Array.from(range.getClientRects()).reduce(([l, r], box) => [Math.min(l, box.left), Math.max(r, box.right)], [1e4, 0]);
    })));
    expect(brand![0]).toBeGreaterThan(clock![1]! + 20);
    expect(brand![1]).toBeLessThan(what![0]! - 20);
  }
});

test("no two things on a page have the same name", async ({ page }) => {
  for (const path of ["/", "/timetable", "/tv", "/admin"]) {
    await page.goto(path);
    await page.waitForTimeout(500);
    const twice = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((e) => e.id).filter((id, i, all) => all.indexOf(id) !== i));
    expect(twice, path).toEqual([]);
  }
});

test("the sun can be moved, and goes back to now", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  await page.getByRole("button", { name: "Asr" }).click();
  await page.clock.runFor(1500);
  await expect(page.locator("#at")).toHaveText("1:52 pm");
  await page.getByRole("button", { name: "Back to now" }).click();
  await page.clock.runFor(1500);
  await expect(page.locator("#at")).toHaveText("11:00 am");
});

test("a moved sun goes back to now by itself, so that nobody finds an old countdown later", async ({ page }) => {
  await openAt(page, "/", "2027-01-14T11:00:00Z");
  await page.getByRole("button", { name: "Asr" }).click();
  await page.clock.runFor(30_000);
  await expect(page.locator("#at")).toHaveText("1:52 pm");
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
  await page.goto("/timetable?month=2027-03");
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

for (const width of [320, 390, 768, 1024, 1280, 1920]) {
  test(`nothing runs off the side at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", "/timetable", "/tv", "/nothing-here"]) {
      await page.goto(path);
      const over = await page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        return [...document.querySelectorAll("h1, h1 span, p, b, a, button, .c, h2, h3")]
          .filter((e) => e.getClientRects().length && !e.closest(".vh, .tvbar"))
          .filter((e) => e.getBoundingClientRect().right > wide + 1 || e.getBoundingClientRect().left < -1)
          .map((e) => `${e.tagName}#${e.id} ${e.textContent?.slice(0, 30)}`);
      });
      expect(over, path).toEqual([]);
    }
  });
}
