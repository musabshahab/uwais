import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// The tests share the database with whatever is in it already, so they keep to days far ahead,
// in a year picked afresh for each run, and undo what they saved.
test.describe.configure({ mode: "serial" });
const YEAR = 2031 + (Math.floor(Date.now() / 1000) % 60);
const MARK = `e2e ${YEAR}`;

const two = (n: number): string => String(n).padStart(2, "0");
const iso = (day: number): string => `${YEAR}-01-${two(day)}`;
const isFriday = (day: number): boolean => new Date(iso(day)).getUTCDay() === 5;
const HEAD = "Date,Fajr,Sunrise,Dhuhr,Asr,Maghrib,Isha,Fajr jamaat,Dhuhr jamaat,Asr jamaat,Maghrib jamaat,Isha jamaat,Jumuah";
const line = (day: number, isha = "17:50"): string =>
  `${two(day)}/01/${YEAR},06:40,08:20,12:15,13:50,16:10,${isha},07:00,12:45,14:30,16:15,19:45,${isFriday(day) ? "12:45" : ""}`;
const JANUARY = Array.from({ length: 31 }, (_, i) => i + 1);
const csv = (lines: string[], name = `${MARK}.csv`) => ({ name, mimeType: "text/csv", buffer: Buffer.from([HEAD, ...lines].join("\r\n")) });

const box = (page: Page, day: number, field: string) => page.locator(`#box-${iso(day)}-${field}`);

async function open(page: Page, part = ""): Promise<void> {
  await page.goto(`/admin${part}`);
  await expect(page.locator("#who")).toContainText("Signed in as");
}

/** Takes back everything this run has saved, newest first. */
async function cleanUp(request: APIRequestContext, baseURL: string): Promise<void> {
  for (;;) {
    const { changes } = (await (await request.get("/admin/api/state")).json()) as { changes: { id: number; what: string; undone_at: string | null }[] };
    const latest = changes.find((c) => !c.undone_at);
    if (!latest || !latest.what.includes(String(YEAR))) return;
    await request.post("/admin/api/undo", { headers: { origin: baseURL }, data: { id: latest.id } });
  }
}
test.afterEach(async ({ page, request, baseURL }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await cleanUp(request, baseURL!);
});

async function importJanuary(page: Page): Promise<void> {
  await page.setInputFiles("#file", csv(JANUARY.map((d) => line(d))));
  await page.getByRole("button", { name: "Save 31 days" }).click();
  await expect(page.locator("#import-note")).toContainText("Saved. 31 days added.");
}

test("imports a file after showing what changes, and undoes it", async ({ page }) => {
  await open(page);
  await page.setInputFiles("#file", csv(JANUARY.map((d) => line(d))));
  const review = page.locator("#review");
  await expect(review.getByRole("heading", { name: "Check before you save" })).toBeFocused();
  await expect(review).toContainText(`has times for 31 days, 1 to 31 January ${YEAR}. All of them are new.`);
  await expect(review).toContainText("Jama’ah times: Fajr, Dhuhr, Asr, Maghrib, Isha and Jumu’ah.");
  await expect(review.locator("tbody tr")).toHaveCount(15);
  await review.getByRole("button", { name: "Show all 31 days" }).click();
  await expect(review.locator("tbody tr")).toHaveCount(31);

  await review.getByRole("button", { name: "Save 31 days" }).click();
  await expect(page.locator("#import-note")).toContainText("Saved. 31 days added.");
  await expect(page.locator("#month-title")).toHaveText(`January ${YEAR}`);
  await expect(box(page, 5, "isha_jamaat")).toHaveValue("19:45");

  // The same file again has nothing to save.
  await page.setInputFiles("#file", csv(JANUARY.map((d) => line(d))));
  await expect(review).toContainText("Every time in this file is already in place");
  await expect(review.getByRole("button", { name: /^Save/ })).toHaveCount(0);
  await page.goto("/admin");

  await expect(page.locator("#changes li").first()).toContainText(`Imported ${MARK}.csv`);
  await page.locator("[data-undo]").click();
  await expect(page.getByRole("alertdialog")).toContainText("The 31 days it added will have no times.");
  await page.getByRole("button", { name: "Undo this change" }).click();
  await expect(page.locator("#undo-note")).toContainText("Undone.");
  await expect(page.locator("#changes li").first()).toContainText("Undone today at");
});

test("refuses files that can’t be right, and says why", async ({ page }) => {
  await open(page);
  const problem = page.locator("#import-note");
  await page.setInputFiles("#file", { name: "old.xls", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("old") });
  await expect(problem).toContainText("This is an old .xls file.");
  await page.setInputFiles("#file", { name: "empty.csv", mimeType: "text/csv", buffer: Buffer.from("") });
  await expect(problem).toContainText("This file is empty.");

  const review = page.locator("#review");
  await page.setInputFiles("#file", csv([1, 2, 3, 4].map((d) => line(d, d === 1 ? "17:50" : "15:00"))));
  await expect(review).toContainText(`Isha is not after Maghrib (3 days, 2 to 4 January ${YEAR})`);
  await expect(review.getByRole("button", { name: "Save 4 days" })).toBeDisabled();
});

test("asks what plain columns mean, and names the cells it can’t read", async ({ page }) => {
  await open(page);
  await importJanuary(page);
  const lines = ["Date,Fajr,Dhuhr,Asr,Maghrib,Isha", `05/01/${YEAR},07:05,13:00,14:40,16:20,20:00`, `06/01/${YEAR},07:05,noonish,14:40,16:20,20:00`];
  await page.setInputFiles("#file", { name: `${MARK} times.csv`, mimeType: "text/csv", buffer: Buffer.from(lines.join("\n")) });
  const review = page.locator("#review");
  await expect(review.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await review.getByRole("radio", { name: "Jama’ah times" }).check();
  await expect(review).toContainText("2 days with times that change");
  await expect(review).toContainText("Cell C3: “noonish” isn’t a time.");
  await expect(review.locator("td.new").first()).toHaveText("was 07:00 now 07:05");
  await review.getByRole("button", { name: "Save 2 days as they are" }).click();
  await expect(box(page, 6, "dhuhr_jamaat")).toHaveValue("12:45");
  await expect(box(page, 6, "isha_jamaat")).toHaveValue("20:00");
});

test("asks about dates that could be read either way", async ({ page }) => {
  await open(page);
  await page.setInputFiles("#file", csv([`05/06/${YEAR}${line(5).slice(10)}`]));
  const review = page.locator("#review");
  await expect(review.getByRole("group", { name: `Which day is 05/06/${YEAR}?` })).toBeVisible();
  await expect(review.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await review.getByRole("radio", { name: `5 June ${YEAR}` }).check();
  await expect(review).toContainText(`has times for 1 day, 5 June ${YEAR}.`);
  await review.getByRole("radio", { name: `6 May ${YEAR}` }).check();
  await expect(review).toContainText(`has times for 1 day, 6 May ${YEAR}.`);
});

test("changes a jamaat time by hand and repeats it", async ({ page }) => {
  await open(page);
  await importJanuary(page);

  await box(page, 10, "isha_jamaat").click();
  await page.keyboard.type("730pm");
  await page.keyboard.press("Enter");
  await expect(box(page, 11, "isha_jamaat")).toBeFocused();
  await expect(box(page, 10, "isha_jamaat")).toHaveValue("19:30");
  await expect(page.locator("#dock")).toContainText("1 change on 1 day");
  await page.locator("#offer-until").fill(iso(16));
  await page.getByRole("button", { name: /^Use it until .* 16 Jan, 6 more days$/ }).click();
  await expect(page.locator("#dock")).toContainText("7 changes on 7 days");

  // Edits outlast a change of month, an emptied box goes back, and nonsense stops the save.
  await page.locator("#month-before").click();
  await page.locator("#month-after").click();
  await expect(box(page, 16, "isha_jamaat")).toHaveValue("19:30");
  await box(page, 20, "fajr").fill("");
  await box(page, 20, "fajr").press("Enter");
  await expect(box(page, 20, "fajr")).toHaveValue("06:40");
  await box(page, 20, "asr").fill("25:70");
  await box(page, 20, "asr").press("Enter");
  await expect(page.locator("#save")).toBeDisabled();
  await box(page, 20, "asr").fill("13.55");
  await box(page, 20, "asr").press("Enter");
  await expect(box(page, 20, "asr")).toHaveValue("13:55");

  await page.getByRole("button", { name: "Save 8 days" }).click();
  await expect(page.locator("#dock-note")).toContainText("Saved. 8 days changed.");
  await page.reload();
  await page.locator("#month-pick").selectOption(`${YEAR}-01`);
  await expect(box(page, 13, "isha_jamaat")).toHaveValue("19:30");
  await expect(box(page, 17, "isha_jamaat")).toHaveValue("19:45");
});

test("Save stays under the pointer, and doesn’t save what nobody has seen", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await importJanuary(page);
  await box(page, 30, "fajr_jamaat").fill("07:05");
  await box(page, 30, "fajr_jamaat").press("Enter");
  await page.getByRole("button", { name: "No, just this day" }).click();

  // A new jamaat time makes an offer appear above Save as the box is left, which is when Save is pressed.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await box(page, 29, "isha_jamaat").fill("20:00");
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const save = (await page.locator("#save").boundingBox())!, middle = [save.x + save.width / 2, save.y + save.height / 2] as const;
  await page.mouse.dblclick(...middle);
  await expect(page.locator("#dock-note")).toContainText("Saved. 2 days changed.");
  await expect(box(page, 30, "isha_jamaat")).toHaveValue("19:45");

  // The warning about this one appears while Save is being pressed, so it takes a second press.
  await box(page, 28, "fajr_jamaat").fill("07:05");
  await box(page, 28, "fajr_jamaat").press("Enter");
  await box(page, 28, "asr_jamaat").fill("12:00");
  await page.locator("#save").click();
  await expect(page.locator("#dock-problems")).toContainText("Asr Jama’ah is before Asr begins");
  await page.getByRole("button", { name: "Save 1 day as they are" }).click();
  await expect(page.locator("#dock-note")).toContainText("Saved. 1 day changed.");
});

test("goes on with the next time while the last one is being saved", async ({ page }) => {
  await open(page);
  await importJanuary(page);
  await box(page, 3, "fajr_jamaat").fill("07:15");
  await box(page, 3, "fajr_jamaat").press("Enter");
  await page.locator("#save").click();
  await box(page, 4, "isha_jamaat").click();
  await page.keyboard.type("201");
  await expect(page.locator("#dock-note")).toContainText("Saved. 1 day changed.");
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(box(page, 4, "isha_jamaat")).toHaveValue("20:15");
});

test("asks which file is right when two disagree about new days, with edits by hand waiting", async ({ page }) => {
  await open(page);
  await importJanuary(page);
  await box(page, 5, "fajr_jamaat").fill("07:15");
  await box(page, 5, "fajr_jamaat").press("Enter");
  const february = (isha: string): string => line(13, isha).replace("/01/", "/02/");
  await page.setInputFiles("#file", [csv([february("17:50")], `${MARK} a.csv`), csv([february("17:55")], `${MARK} b.csv`)]);
  const review = page.locator("#review");
  await expect(page.locator("#dock")).toBeHidden();
  await expect(review.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await expect(review.getByRole("group", { name: "Where the sheets disagree, which one is right?" })).toContainText(`Isha (13 February ${YEAR}): 17:50 on “${MARK} a.csv” and 17:55 on “${MARK} b.csv”.`);
  await review.getByRole("radio", { name: `${MARK} a.csv` }).check();
  await expect(review.locator(".changes.added")).toContainText("17:50");
  await review.getByRole("button", { name: "Don’t import" }).click();
  await expect(page.locator("#dock")).toContainText("1 change on 1 day");
  await expect(box(page, 5, "fajr_jamaat")).toHaveValue("07:15");
});

test("keeps the edits when the sign-in runs out", async ({ page }) => {
  await open(page);
  await importJanuary(page);
  await box(page, 3, "fajr_jamaat").fill("07:15");
  await box(page, 3, "fajr_jamaat").press("Enter");
  await page.route("**/admin/api/days", (route) => route.fulfill({ status: 302, headers: { location: "https://team.example/login" } }));
  await page.locator("#save").click();
  await expect(page.locator("#reconnect")).toContainText("Your sign-in has run out. Reload the page to sign in again.");
  await expect(page.locator("#reconnect").getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(box(page, 3, "fajr_jamaat")).toHaveValue("07:15");
  await page.unroute("**/admin/api/days");
  await page.locator("#save").click();
  await expect(page.locator("#dock-note")).toContainText("Saved. 1 day changed.");
  await expect(page.locator("#reconnect")).toBeHidden();
});

test("changes one day on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await importJanuary(page);
  await page.locator(`[data-day="${iso(8)}"]`).click();
  await box(page, 8, "dhuhr_jamaat").fill("1:00");
  // Enter means done here, and stays on the day.
  await box(page, 8, "dhuhr_jamaat").press("Enter");
  await expect(box(page, 8, "dhuhr_jamaat")).toHaveValue("13:00");
  await page.getByRole("button", { name: "Save 1 day" }).click();
  await expect(page.locator("#dock-note")).toContainText("Saved. 1 day changed.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("writes, changes and deletes an announcement", async ({ page }) => {
  const title = `Test ${MARK} <b>&`;
  await open(page, "#announcements");
  await page.getByRole("button", { name: "Write an announcement" }).click();
  await page.getByRole("button", { name: "Add this announcement" }).click();
  await expect(page.locator("#form-note")).toContainText("Give the announcement a title.");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("First day to show it").fill(iso(5));
  await page.getByLabel("Last day to show it").fill(iso(4));
  await page.getByRole("button", { name: "Add this announcement" }).click();
  await expect(page.locator("#form-note")).toContainText("The last day is before the first day.");
  await page.getByLabel("Last day to show it").fill(iso(9));
  await page.getByLabel("Text", { exact: true }).fill("x".repeat(2003));
  await page.getByRole("button", { name: "Add this announcement" }).click();
  await expect(page.locator("#form-note")).toContainText("This is 3 characters too long. Shorten it to 2,000.");
  await page.getByLabel("Text", { exact: true }).fill("At the mosque");
  await page.getByLabel("First day to show it").fill("0027-01-05");
  await page.getByRole("button", { name: "Add this announcement" }).click();
  await expect(page.locator("#form-note")).toContainText("This date isn’t finished.");
  await page.getByLabel("First day to show it").fill(iso(5));
  await page.getByRole("radio", { name: "Night" }).check();
  await page.getByRole("button", { name: "Add this announcement" }).click();
  await expect(page.locator("#notice-note")).toContainText(`It will show from 5 January ${YEAR}.`);

  const item = page.locator("section", { hasText: "Coming up" }).locator("li", { hasText: title });
  await item.getByRole("button", { name: /^Edit/ }).click();
  await expect(page.getByRole("radio", { name: "Night" })).toBeChecked();
  await page.getByLabel("One line for the TV").fill("Said on the TV");
  await page.getByRole("button", { name: "Save the changes" }).click();
  await expect(item).toContainText("On the TV: Said on the TV");

  await item.getByRole("button", { name: /^Delete/ }).click();
  await item.getByRole("button", { name: "Delete it" }).click();
  await expect(page.locator("#notice-note")).toContainText("Deleted");
  await expect(item).toHaveCount(0);
});

/** Takes away the announcements of a test, however it ended. */
async function removeNotices(request: APIRequestContext, baseURL: string, title: string): Promise<void> {
  const { notices } = (await (await request.get("/admin/api/state")).json()) as { notices: { id: number; title: string }[] };
  for (const { id } of notices.filter((n) => n.title === title)) await request.delete(`/admin/api/notices/${id}`, { headers: { origin: baseURL } });
}

const STATE = "**/admin/api/state";
/** Lets a save through to the server, but not its answer back. */
const loseAnswer = (page: Page, path: string) => page.route(`**/admin/api/${path}`, async (route) => {
  await route.fetch();
  await route.abort();
});

/** Lets the page read nothing until it is let go, and then one answer at a time, in the order they were asked for. */
async function holdState(page: Page): Promise<() => Promise<void>> {
  let go!: () => void;
  let last = new Promise<void>((resolve) => (go = resolve));
  await page.route(STATE, (route) => (last = last.then(async () => route.fulfill({ response: await route.fetch() }))));
  return async () => {
    go();
    await last;
    await page.unroute(STATE);
  };
}

async function writeAnnouncement(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "Write an announcement" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("First day to show it").fill(iso(5));
  await page.getByRole("button", { name: "Add this announcement" }).click();
}

test("finds out by itself that times were saved, or a change undone, when the answer gets lost", async ({ page }) => {
  await open(page);
  await importJanuary(page);
  await box(page, 3, "fajr_jamaat").fill("07:15");
  await box(page, 3, "fajr_jamaat").press("Enter");
  await loseAnswer(page, "days");
  await page.locator("#save").click();
  await expect(page.locator("#dock-note")).toHaveText("Saved.");
  await expect(box(page, 3, "fajr_jamaat")).toHaveValue("07:15");

  // The same when it breaks off half way.
  await page.unrouteAll();
  await page.route("**/admin/api/days", async (route) => route.fulfill({ response: await route.fetch(), body: '{"add' }));
  await box(page, 3, "fajr_jamaat").fill("07:10");
  await box(page, 3, "fajr_jamaat").press("Enter");
  await page.locator("#save").click();
  await expect(page.locator("#dock-note")).toHaveText("Saved.");

  // Said to have failed, it would be tried again, and that would take back the change before it as well.
  await loseAnswer(page, "undo");
  await page.locator("[data-undo]").click();
  await page.getByRole("button", { name: "Undo this change" }).click();
  await expect(page.locator("#undo-note")).toContainText("Undone.");
  await expect(box(page, 3, "fajr_jamaat")).toHaveValue("07:15");

  // Here nothing gets through, so nobody can tell. The second try is refused, because the first one went through.
  await page.route(STATE, (route) => route.abort());
  await page.locator("[data-undo]").click();
  await page.getByRole("button", { name: "Undo this change" }).click();
  await expect(page.locator("#undo-note")).toContainText("so this may not have gone through");
  await page.unrouteAll();
  await page.locator("[data-undo]").click();
  await page.getByRole("button", { name: "Undo this change" }).click();
  await expect(page.locator("#undo-note")).toContainText("Undone.");
});

test("an announcement whose answer got lost is there once", async ({ page, request, baseURL }) => {
  const title = `Lost ${MARK}`, items = page.locator("#notice-list li", { hasText: title });
  try {
    await open(page, "#announcements");
    await loseAnswer(page, "notices");
    await page.route(STATE, (route) => route.abort());
    await writeAnnouncement(page, title);
    await expect(page.locator("#form-note")).toContainText("this may not have gone through. Anything you typed is still here. Try again in a minute.");
    await page.unroute(STATE);
    await page.getByRole("button", { name: "Add this announcement" }).click();
    await expect(page.locator("#notice-note")).toContainText(`Saved “${title}”.`);
    await expect(items).toHaveCount(1);
  } finally {
    await removeNotices(request, baseURL!, title);
  }
});

test("says that something is saved when the page can’t be read again, and catches up", async ({ page, request, baseURL }) => {
  const title = `Unread ${MARK}`, said = page.locator("#notice-note"), item = page.locator("#notice-list li", { hasText: title });
  const behind = page.locator("#reconnect"), catchUp = behind.getByRole("button", { name: "Bring it up to date" });
  try {
    await open(page);
    await importJanuary(page);
    await page.route(STATE, (route) => route.abort());
    await box(page, 3, "fajr_jamaat").fill("07:15");
    await box(page, 3, "fajr_jamaat").press("Enter");
    await page.locator("#save").click();
    await expect(page.locator("#dock-note")).toHaveText("Saved. 1 day changed.");
    await expect(behind).toContainText("This page couldn’t be brought up to date.");
    await expect(box(page, 3, "fajr_jamaat")).toHaveValue("07:15");
    await expect(page.locator("#save")).toBeHidden();
    await catchUp.click();
    await expect(catchUp).toBeEnabled();
    await page.unroute(STATE);
    await catchUp.click();
    await expect(behind).toBeHidden();
    await expect(box(page, 3, "fajr_jamaat")).toHaveValue("07:15");

    await page.getByRole("link", { name: "Announcements" }).click();
    await page.route(STATE, (route) => route.abort());
    await writeAnnouncement(page, title);
    await expect(said).toContainText(`Saved “${title}”. It will show from 5 January ${YEAR}.`);
    await page.unroute(STATE);
    await catchUp.click();
    await expect(item).toBeVisible();
    await page.route(STATE, (route) => route.abort());
    await item.getByRole("button", { name: /^Delete/ }).click();
    await item.getByRole("button", { name: "Delete it" }).click();
    await expect(said).toContainText(`Deleted “${title}”.`);
    await expect(item).toHaveCount(0);
    await expect(behind).toBeVisible();
  } finally {
    await removeNotices(request, baseURL!, title);
  }
});

test("a save that nobody could tell about is settled once the page is read again", async ({ page }) => {
  await open(page);
  await importJanuary(page);
  await box(page, 3, "fajr_jamaat").fill("07:15");
  await box(page, 3, "fajr_jamaat").press("Enter");
  await loseAnswer(page, "days");
  await page.route(STATE, (route) => route.abort());
  await page.locator("#save").click();
  await expect(page.locator("#dock-note")).toContainText("so this may not have gone through");
  await page.unrouteAll();
  // As when someone comes back to this tab.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("#dock-note")).toHaveText("Saved.");

  // Or when the change is thrown away, because the boxes then go back to the saved times.
  await box(page, 3, "fajr_jamaat").fill("07:20");
  await box(page, 3, "fajr_jamaat").press("Enter");
  await loseAnswer(page, "days");
  await page.route(STATE, (route) => route.abort());
  await page.locator("#save").click();
  await expect(page.locator("#dock-note")).toContainText("so this may not have gone through");
  await page.unrouteAll();
  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("button", { name: "Discard them" }).click();
  await expect(box(page, 3, "fajr_jamaat")).toHaveValue("07:20");
});

test("what was just saved doesn’t count as unsaved when the sign-in runs out right after", async ({ page }) => {
  await open(page);
  await importJanuary(page);
  await page.route(STATE, (route) => route.fulfill({ status: 302, headers: { location: "https://team.example/login" } }));
  await box(page, 3, "fajr_jamaat").fill("07:15");
  await box(page, 3, "fajr_jamaat").press("Enter");
  await page.locator("#save").click();
  await expect(page.locator("#reconnect")).toContainText("Your sign-in has run out.");
  await expect(page.locator("#reconnect")).not.toContainText("haven’t saved");
  await expect(page.locator("#dock-note")).toHaveText("Saved. 1 day changed.");
});

test("the next announcement can be written while the page is still reading after the last one", async ({ page, request, baseURL }) => {
  const title = `First ${MARK}`;
  try {
    await open(page, "#announcements");
    const letGo = await holdState(page);
    await writeAnnouncement(page, title);
    await expect(page.locator("#notice-note")).toContainText(`Saved “${title}”.`);
    await page.getByRole("button", { name: "Write an announcement" }).click();
    await page.getByLabel("Title", { exact: true }).fill("The next one");
    await letGo();
    await expect(page.locator("#notice-list li", { hasText: title })).toHaveCount(1);
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("The next one");
  } finally {
    await removeNotices(request, baseURL!, title);
  }
});

test("two people can work on the same announcement", async ({ page, request, baseURL }) => {
  const title = `Shared ${MARK}`, headers = { origin: baseURL! }, item = page.locator("#notice-list li", { hasText: title });
  const notice = { label: "", title, body: "At 2 pm", tv: "", sky: "day", from: iso(5), until: null };
  const saved = async () => ((await (await request.get("/admin/api/state")).json()) as { notices: { id: number; title: string; body: string; tv: string }[] }).notices.filter((n) => n.title === title);
  const text = page.getByLabel("Text", { exact: true }), tv = page.getByLabel("One line for the TV");
  try {
    await request.post("/admin/api/notices", { headers, data: notice });
    await open(page, "#announcements");
    const path = `/admin/api/notices/${(await saved())[0]!.id}`;

    // Changed since this page was read, and then again while the form is open.
    await request.put(path, { headers, data: { ...notice, body: "At 3 pm" } });
    await item.getByRole("button", { name: /^Edit/ }).click();
    await expect(text).toHaveValue("At 3 pm");
    await request.put(path, { headers, data: { ...notice, body: "At 4 pm" } });
    await tv.fill("Come along");
    await page.getByRole("button", { name: "Save the changes" }).click();
    await expect(page.locator("#notice-note")).toContainText(`Saved “${title}”.`);
    expect(await saved()).toMatchObject([{ body: "At 4 pm", tv: "Come along" }]);

    // Nobody can tell if this went through, so changing it back has to be saved as well.
    await item.getByRole("button", { name: /^Edit/ }).click();
    await tv.fill("Stay away");
    await loseAnswer(page, "notices/*");
    let sent = false;
    await page.route(STATE, (route) => (sent ? route.abort() : route.continue()));
    await page.route("**/admin/api/notices/*", async (route) => {
      sent = true;
      await route.fallback();
    });
    await page.getByRole("button", { name: "Save the changes" }).click();
    await expect(page.locator("#form-note")).toContainText("so this may not have gone through");
    expect(await saved()).toMatchObject([{ tv: "Stay away" }]);
    await page.unrouteAll();
    await tv.fill("Come along");
    await page.getByRole("button", { name: "Save the changes" }).click();
    await expect(page.locator("#notice-note")).toContainText(`Saved “${title}”.`);
    expect(await saved()).toMatchObject([{ tv: "Come along" }]);

    // Deleted while the form is open.
    await item.getByRole("button", { name: /^Edit/ }).click();
    await text.fill("At 5 pm");
    await request.delete(path, { headers });
    await page.getByRole("button", { name: "Save the changes" }).click();
    await expect(page.locator("#form-note")).toContainText("Add it again to keep it.");
    await page.getByRole("button", { name: "Add this announcement" }).click();
    await expect(page.locator("#notice-note")).toContainText(`Saved “${title}”.`);
    expect(await saved()).toMatchObject([{ body: "At 5 pm", tv: "Come along" }]);

    // And before it is opened.
    await request.delete(`/admin/api/notices/${(await saved())[0]!.id}`, { headers });
    await item.getByRole("button", { name: /^Edit/ }).click();
    await expect(page.locator("#notice-note")).toContainText("Someone has deleted this announcement.");
    await expect(item).toHaveCount(0);
  } finally {
    await removeNotices(request, baseURL!, title);
  }
});

test("a slow Edit opens nothing over what someone has gone on to", async ({ page, request, baseURL }) => {
  const titles = [`One ${MARK}`, `Two ${MARK}`] as const, headers = { origin: baseURL! };
  const edit = (title: string) => page.locator("#notice-list li", { hasText: title }).getByRole("button", { name: /^(Edit|Opening)/ });
  try {
    for (const title of titles) await request.post("/admin/api/notices", { headers, data: { label: "", title, body: "", tv: "", sky: "day", from: iso(5), until: null } });
    await open(page, "#announcements");
    let letGo = await holdState(page);
    await edit(titles[0]).click();
    await edit(titles[1]).click();
    await letGo();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue(titles[1]);
    await page.getByRole("button", { name: "Cancel" }).click();
    letGo = await holdState(page);
    await edit(titles[0]).click();
    await page.getByRole("link", { name: "Times", exact: true }).click();
    await letGo();
    await page.getByRole("link", { name: "Announcements" }).click();
    await expect(edit(titles[0])).toHaveText("Edit");
    await expect(page.getByLabel("Title", { exact: true })).toHaveCount(0);
  } finally {
    for (const title of titles) await removeNotices(request, baseURL!, title);
  }
});

test("a slow reading after a save leaves alone what has been done since", async ({ page }) => {
  await open(page);
  // After an import: the month, and what is being typed.
  const review = page.locator("#review");
  await page.setInputFiles("#file", csv(JANUARY.map((d) => line(d))));
  await expect(review.getByRole("button", { name: "Save 31 days" })).toBeVisible();
  let letGo = await holdState(page);
  await review.getByRole("button", { name: "Save 31 days" }).click();
  await expect(page.locator("#import-note")).toContainText("Saved. 31 days added.");
  await expect(page.locator("#month-title")).toHaveText(`January ${YEAR}`);
  await box(page, 4, "isha_jamaat").click();
  await page.keyboard.type("201");
  await letGo();
  await expect(page.locator("#changes li").first()).toContainText(`Imported ${MARK}.csv`);
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(box(page, 4, "isha_jamaat")).toHaveValue("20:15");
  await expect(page.locator("#import-note")).toContainText("Saved. 31 days added.");

  // After a save by hand: what was read before the next save doesn’t put its old time back.
  const early = await page.request.get("/admin/api/state"), body = await early.text();
  await page.route(STATE, async (route) => {
    await second;
    await route.fulfill({ response: early, body });
  }, { times: 1 });
  let saved!: () => void;
  const second = new Promise<void>((resolve) => (saved = resolve));
  await page.locator("#save").click();
  await expect(page.locator("#dock-note")).toContainText("Saved. 1 day changed.");
  letGo = await holdState(page);
  await box(page, 5, "isha_jamaat").fill("20:30");
  await box(page, 5, "isha_jamaat").press("Enter");
  await page.locator("#save").click();
  await expect(page.locator("#dock-note")).toContainText("Saved. 1 day changed.");
  saved();
  await page.waitForTimeout(300);
  await expect(box(page, 5, "isha_jamaat")).toHaveValue("20:30");
  await letGo();
  await expect(box(page, 5, "isha_jamaat")).toHaveValue("20:30");
});

test("changes the mosque details and puts them back", async ({ page }) => {
  await open(page, "#details");
  const quiet = page.getByLabel("Minutes to ask for silence"), minutes = await quiet.inputValue();
  await quiet.fill("lots");
  await page.getByRole("button", { name: "Save the details" }).click();
  await expect(page.locator("#details-note")).toContainText("Type a whole number of minutes from 0 to 60.");
  await quiet.fill(minutes);
  // The phone number, because the tests of the TV run at the same time and count on the minutes staying as they are.
  const phone = page.getByLabel("Phone"), before = await phone.inputValue();
  for (const value of [before === "020 7946 0001" ? "020 7946 0002" : "020 7946 0001", before]) {
    // The first time the answer gets lost, and the page finds out by itself that it is saved.
    if (value !== before) await loseAnswer(page, "site");
    else await page.unrouteAll();
    await phone.fill(value);
    await page.getByRole("button", { name: "Save the details" }).click();
    await expect(page.locator("#details-note")).toContainText("Saved.");
    await page.reload();
    await expect(phone).toHaveValue(value);
  }
});

test("the office chooses the first day of Ramadan, and the Ramadan calendar starts on it", async ({ page, request, baseURL }) => {
  const days = page.getByRole("group", { name: /^On which day does Ramadan \d+ start\?$/ }).getByRole("radio");
  const set = (ramadan: string) => request.put("/admin/api/site", { headers: { origin: baseURL! }, data: { ramadan } });
  const { site } = (await (await request.get("/admin/api/state")).json()) as { site: { ramadan: string } };
  // The form asks about the Ramadan that is on or comes next, on any date on which this test runs.
  await page.clock.setFixedTime("2027-01-15T12:00:00Z");
  try {
    await set("");
    await open(page, "#details");
    await expect(days).toHaveCount(3);
    for (const [n, says] of [[2, "one day later"], [0, "one day earlier"], [1, "as calculated"]] as const) {
      await days.nth(n).check();
      const sent = page.waitForRequest("**/admin/api/site");
      await page.getByRole("button", { name: "Save the details" }).click();
      const { ramadan, ...others } = (await sent).postDataJSON() as { ramadan: string };
      expect(others).toEqual({});
      expect(ramadan, says).toMatch(n === 1 ? /^$/ : /^\d{4}-\d\d-\d\d$/);
      await expect(page.locator("#details-note")).toContainText("Saved.");
      await page.reload();
      await expect(days.nth(n)).toBeChecked();
      // "Monday 8 February", on the first row of the calendar as "Mon 8 Feb".
      const label = await days.nth(n).locator("xpath=..").innerText(), [, weekday, day, month] = /^\s*(\w{3})\w* (\d+) (\w{3})/.exec(label)!;
      expect(label).toContain(says);
      const calendar = await (await request.get("/ramadan")).text();
      // The server goes by the real date, and has another Ramadan or none from May 2027.
      if (calendar.includes('<h1 id="mname">Ramadan 1448<')) expect(/<td class="hj">(.*?)<\/td>/.exec(calendar)![1]).toContain(`${weekday} ${day} ${month}`);
    }
  } finally {
    await set(site.ramadan);
  }
});

test("saving one detail leaves the others as someone else has just saved them", async ({ page, request, baseURL }) => {
  const headers = { origin: baseURL! }, { site } = (await (await request.get("/admin/api/state")).json()) as { site: { phone: string; address: string } };
  const elsewhere = (phone: string) => request.put("/admin/api/site", { headers, data: { phone } });
  const save = page.getByRole("button", { name: "Save the details" }), address = page.getByLabel("Address");
  try {
    await open(page, "#details");
    await elsewhere("020 7946 0003");
    await address.fill(`1 ${MARK}`);
    await save.click();
    await expect(page.locator("#details-note")).toContainText("Saved.");
    await expect(page.getByLabel("Phone")).toHaveValue("020 7946 0003");
    await elsewhere("020 7946 0004");
    await address.fill(`2 ${MARK}`);
    const sent = page.waitForRequest("**/admin/api/site");
    await save.click();
    expect((await sent).postDataJSON()).toEqual({ address: `2 ${MARK}` });
    await expect(page.getByLabel("Phone")).toHaveValue("020 7946 0004");

    // Nobody can tell if this went through, so putting it back has to be saved as well.
    await loseAnswer(page, "site");
    await page.route(STATE, (route) => route.abort());
    await address.fill(`3 ${MARK}`);
    await save.click();
    await expect(page.locator("#details-note")).toContainText("so this may not have gone through");
    await page.unrouteAll();
    await address.fill(`2 ${MARK}`);
    await save.click();
    await expect(page.locator("#details-note")).toContainText("Saved.");
    await expect(address).toHaveValue(`2 ${MARK}`);
  } finally {
    await request.put("/admin/api/site", { headers, data: { phone: site.phone, address: site.address } });
  }
});
