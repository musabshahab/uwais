import { env, exports } from "cloudflare:workers";
import { describe, expect, test, vi } from "vitest";
import { addDays, pack, type DayPatch, type DayRow } from "../../src/shared/times.ts";
import { admin } from "../../src/worker/admin.ts";
import { dayRow, daysFrom, get, OFFICE, ORIGIN, packed, save, send, state, times, token } from "./visitor.ts";

const MONDAY = "2027-01-04";
const EID = { label: "Friday", title: "Eid prayer", body: "In the park.\n\nBring a mat.", tv: "Eid prayer at 9", sky: "dawn", from: null, until: null };

const latest = async (): Promise<number> => (await state()).changes[0]!.id;
const undo = (id: unknown): Promise<Response> => send("POST", "/admin/api/undo", { id });

/** Runs something that must be refused, and checks that nothing at all was saved. */
async function changesNothing(attempt: () => Promise<Response>): Promise<Response> {
  const before = await state(), response = await attempt();
  expect(await state()).toEqual(before);
  return response;
}

describe("without signing in", () => {
  // Read from the code itself, so a route added later is checked too.
  const routes = [...new Set(admin.routes.map(({ method, path }) =>
    `${method === "ALL" ? "GET" : method} ${`/admin${path}`.replace(/:id\{.*?\}/, "1").replace("*", "anything")}`))];

  test("the list of routes was read", () => {
    expect(routes).toEqual(expect.arrayContaining(["GET /admin/", "GET /admin/api/state", "POST /admin/api/days", "DELETE /admin/api/notices/1"]));
  });

  test.each([
    ...routes, "GET /admin", "HEAD /admin", "OPTIONS /admin/api/state", "PATCH /admin/api/site", "GET /admin/api/nothing",
    // Spellings that the browser, or this server, reads as one of the above.
    "GET /admin/%2e%2e/admin/api/state", "GET /timetable/../admin/api/state", "GET /admin/./api/state", "GET /admin//api/state",
    "GET /%61dmin/api/state", "GET /%61dmin", "GET /admin\\api\\state", "GET /admin?signed-in=yes", "GET /admin/index.html",
  ])("%s is refused", async (route) => {
    const [method, path] = route.split(" ") as [string, string];
    const response = await exports.default.fetch(new Request(ORIGIN + path, { method, headers: { origin: ORIGIN } }));
    expect(response.status).toBe(403);
    expect(await response.text()).toBe(method === "HEAD" ? "" : "You need to sign in to open this page.");
  });

  // These are not the admin page's address, so they find nothing. What matters is that they don't find the admin page.
  test.each(["//admin", "//admin/api/state", "/ADMIN", "/Admin/api/state", "/admin%2fapi%2fstate", "/admin.html", "/admin;/api/state", "/%2561dmin"])("GET %s finds nothing", async (path) => {
    expect((await get(path)).status).toBe(404);
  });

  test("a token that doesn't check out is no better than none", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const bad of [await token({ email: OFFICE, expires: "-1h" }), await token({ email: OFFICE, audience: "another-app" }), "nonsense"]) {
      const response = await send("GET", "/admin/api/state", undefined, { "cf-access-jwt-assertion": bad });
      expect(response.status).toBe(403);
    }
  });
});

test("someone signed in sees the state, and it is never stored on the way", async () => {
  await save([dayRow(MONDAY)]);
  const response = await send("GET", "/admin/api/state");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ who: OFFICE, days: [pack(dayRow(MONDAY))], site: { name: "UWAIS Foundation" }, notices: [], changes: [{ who: OFFICE }] });
});

describe("saving days", () => {
  test("adds days and notes who did it", async () => {
    const rows = daysFrom(MONDAY, 3);
    expect(await save(rows, "2027 timetable")).toEqual({ added: 3, changed: 0, same: 0 });
    const { days, changes } = await state();
    expect(days).toEqual(packed(rows));
    expect(changes).toMatchObject([{ who: OFFICE, what: "2027 timetable", added: 3, changed: 0, undone_at: null }]);
  });

  test("changes one time and leaves everything else alone", async () => {
    await save(daysFrom(MONDAY, 3));
    expect(await save([{ date: addDays(MONDAY, 1), asr_jamaat: 860 }])).toEqual({ added: 0, changed: 1, same: 0 });
    expect((await state()).days).toEqual(packed([dayRow(MONDAY), dayRow(addDays(MONDAY, 1), { asr_jamaat: 860 }), dayRow(addDays(MONDAY, 2))]));
  });

  test("a blank leaves the time as it is", async () => {
    await save([dayRow(MONDAY)]);
    await send("POST", "/admin/api/days", { patches: [{ date: MONDAY, fajr_jamaat: null, isha_jamaat: 1085 }] });
    expect((await state()).days).toEqual([pack(dayRow(MONDAY, { isha_jamaat: 1085 }))]);
  });

  test("saving the same times again changes nothing", async () => {
    await save([dayRow(MONDAY)]);
    const response = await changesNothing(() => send("POST", "/admin/api/days", { patches: [dayRow(MONDAY)] }));
    expect(await response.json()).toEqual({ added: 0, changed: 0, same: 1 });
  });

  test("a whole year fits in one save", async () => {
    expect(await save(daysFrom("2027-01-01", 365))).toEqual({ added: 365, changed: 0, same: 0 });
    expect((await state()).days).toHaveLength(365);
  });

  test("an Isha after midnight is kept with its own day", async () => {
    await save([dayRow(MONDAY, { isha: 1450, isha_jamaat: 1460 })]);
    expect((await state()).days).toEqual([pack(dayRow(MONDAY, { isha: 1450, isha_jamaat: 1460 }))]);
  });

  test.each<[string, DayPatch | DayRow, string]>([
    ["times in the wrong order", dayRow("2027-01-05", { asr: 700 }), "Asr is not after Dhuhr"],
    ["a new day without all its beginning times", { date: "2027-01-05", fajr: 392 }, "Sunrise has no beginning time"],
    ["a time that isn't on the clock", dayRow("2027-01-05", { isha: 1700 }), "Isha is not a time of day"],
  ])("%s: refused, and the good days with it are not saved either", async (_, bad, text) => {
    await save([dayRow(MONDAY)]);
    const response = await changesNothing(() => send("POST", "/admin/api/days", { patches: [{ date: MONDAY, asr_jamaat: 860 }, bad] }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ problems: expect.arrayContaining([expect.objectContaining({ level: "error", date: "2027-01-05", text })]) });
  });

  test.each<[string, unknown]>([
    ["nothing", ""],
    ["text that isn't JSON", "{patches:"],
    ["no list", { patches: "all" }],
    ["an empty list", { patches: [] }],
    ["a list of something else", { patches: ["2027-01-04"] }],
    ["a date that doesn't exist", { patches: [{ date: "2027-02-30", fajr: 392 }] }],
    ["a date in another form", { patches: [{ date: "4/1/2027", fajr: 392 }] }],
    ["a time as text", { patches: [{ ...dayRow(MONDAY), fajr: "6:32" }] }],
    ["a time with a fraction", { patches: [{ ...dayRow(MONDAY), fajr: 392.5 }] }],
    ["more days than any timetable has", { patches: daysFrom("2027-01-01", 1501) }],
  ])("%s can't be read", async (_, body) => {
    const response = await changesNothing(() => send("POST", "/admin/api/days", body, { "content-type": "application/json" }));
    expect(response.status).toBe(400);
  });
});

describe("two people saving at the same moment", () => {
  test("both changes to one day are kept", async () => {
    await save([dayRow(MONDAY)]);
    await Promise.all([save([{ date: MONDAY, asr_jamaat: 860 }]), save([{ date: MONDAY, isha_jamaat: 1085 }]), save([{ date: MONDAY, fajr_jamaat: 425 }])]);
    const { days, changes } = await state();
    expect(days).toEqual([pack(dayRow(MONDAY, { asr_jamaat: 860, isha_jamaat: 1085, fajr_jamaat: 425 }))]);
    expect(changes).toHaveLength(4);
    // Each change knows the day as the one before it left it, so undoing steps back cleanly.
    for (const { id } of changes.slice(0, 3)) expect((await undo(id)).status).toBe(200);
    expect((await state()).days).toEqual([pack(dayRow(MONDAY))]);
  });

  test("a save that is wrong next to the other one is refused", async () => {
    await save([dayRow(MONDAY)]);
    // Each is right by itself, but Asr can't begin after Maghrib.
    const answers = await Promise.all([{ asr: 936 }, { maghrib: 930 }].map((times) => send("POST", "/admin/api/days", { patches: [{ date: MONDAY, ...times }] })));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 422]);
  });

  test("an undo doesn't put old times over a new change", async () => {
    await save([dayRow(MONDAY)]);
    await save([{ date: MONDAY, asr_jamaat: 860 }]);
    const [undone] = await Promise.all([undo(await latest()), save([{ date: MONDAY, isha_jamaat: 1085 }])]);
    expect((await state()).days).toEqual([pack(dayRow(MONDAY, { isha_jamaat: 1085, ...(undone.status === 200 ? {} : { asr_jamaat: 860 }) }))]);
  });

  test("different details are all kept", async () => {
    await Promise.all([{ address: "1 High Street" }, { phone: "0123 456" }, { quiet: 5 }].map((news) => send("PUT", "/admin/api/site", news)));
    expect((await state()).site).toMatchObject({ address: "1 High Street", phone: "0123 456", quiet: 5 });
  });

  test("someone who never gets a turn is told that nothing was saved", async () => {
    await save([dayRow(MONDAY)]);
    // Every time this save has read the days, somebody else saves something.
    const batch = env.DB.batch.bind(env.DB);
    const overtaken = vi.spyOn(env.DB, "batch").mockImplementation(async (statements) => {
      await env.DB.prepare("UPDATE settings SET value = CAST(value AS INTEGER) + 1 WHERE key = 'version'").run();
      return batch(statements);
    });
    const before = (await state()).days, response = await send("POST", "/admin/api/days", { patches: [{ date: MONDAY, asr_jamaat: 860 }] });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Other people are saving at this moment, so nothing was saved. Try again." });
    expect(overtaken).toHaveBeenCalled();
    overtaken.mockRestore();
    expect((await state()).days).toEqual(before);
  });
});

describe("undo", () => {
  test("puts the days back as they were", async () => {
    await save(daysFrom(MONDAY, 2));
    await save([{ date: MONDAY, asr_jamaat: 860 }, dayRow(addDays(MONDAY, 1), { fajr: 393 })]);
    expect((await undo(await latest())).status).toBe(200);
    const { days, changes } = await state();
    expect(days).toEqual(packed(daysFrom(MONDAY, 2)));
    expect(changes.map((c) => c.undone_at !== null)).toEqual([true, false]);
  });

  test("steps back twice, and the days that were added go again", async () => {
    await save([dayRow(MONDAY)]);
    const first = await latest();
    await save([{ date: MONDAY, asr_jamaat: 860 }, dayRow(addDays(MONDAY, 1))]);
    expect((await undo(await latest())).status).toBe(200);
    expect((await state()).days).toEqual([pack(dayRow(MONDAY))]);
    expect((await undo(first)).status).toBe(200);
    expect((await state()).days).toEqual([]);
  });

  test("only takes the latest change, so nobody undoes someone else's by mistake", async () => {
    await save([dayRow(MONDAY)]);
    const first = await latest();
    await save([{ date: MONDAY, asr_jamaat: 860 }]);
    const second = await latest();
    for (const id of [first, second + 1, -1]) expect((await changesNothing(() => undo(id))).status).toBe(409);
    expect((await undo(second)).status).toBe(200);
    expect((await changesNothing(() => undo(second))).status).toBe(409);
  });

  test("needs to be told which change", async () => {
    for (const id of [undefined, null, "1"]) expect((await changesNothing(() => undo(id))).status).toBe(400);
  });

  test("works again after a new change", async () => {
    await save([dayRow(MONDAY)]);
    await save([{ date: MONDAY, asr_jamaat: 860 }]);
    await undo(await latest());
    await save([{ date: MONDAY, asr_jamaat: 870 }]);
    await undo(await latest());
    expect((await state()).days).toEqual([pack(dayRow(MONDAY))]);
  });
});

const WRITES: [string, string, unknown][] = [
  ["POST", "/admin/api/days", { patches: [dayRow(MONDAY)] }],
  ["POST", "/admin/api/undo", { id: 1 }],
  ["PUT", "/admin/api/site", { name: "Another name" }],
  ["POST", "/admin/api/notices", EID],
  ["PUT", "/admin/api/notices/1", EID],
  ["DELETE", "/admin/api/notices/1", undefined],
];

describe("writes that don't come from the admin page", () => {
  // Access lets the person's own browser through whichever site sent it, so the origin is what stops other sites.
  test.each(WRITES)("%s %s from another site is refused", async (method, path, body) => {
    for (const origin of ["https://elsewhere.test", "https://uwais.test.elsewhere.test", "http://uwais.test", "null", null]) {
      const response = await changesNothing(() => send(method, path, body, { origin }));
      expect(response.status).toBe(403);
    }
  });

  test("only JSON is read, which a form on another site can't send", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", null]) {
      const response = await changesNothing(() => send("PUT", "/admin/api/site", { name: "Another name" }, { "content-type": type }));
      expect(response.status).toBe(415);
    }
  });

  test("a huge request is refused", async () => {
    const response = await changesNothing(() => send("PUT", "/admin/api/site", { name: "Another name", address: "x".repeat(1_000_000) }));
    expect(response.status).toBe(413);
  });

  test("so is one that doesn't say how big it is", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"name":"Another name"}'));
        controller.close();
      },
    });
    const response = await changesNothing(() => send("PUT", "/admin/api/site", body, { "content-type": "application/json" }));
    expect(response.status).toBe(413);
  });
});

describe("mosque details", () => {
  test("are tidied, saved and shown to visitors", async () => {
    const site = { name: "Masjid Test", address: "1 High Street", phone: "0123 456", email: "hello@uwais.test", hijriShift: -1, ramadan: "2027-02-09", quiet: 5 };
    const response = await send("PUT", "/admin/api/site", { ...site, name: "  Masjid Test ", colour: "red" });
    expect(await response.json()).toEqual(site);
    expect((await state()).site).toEqual(site);
    expect((await times()).site).toEqual(site);
  });

  test("need a name", async () => {
    for (const body of [{ name: "  " }, { address: "1 High Street", name: "" }, { name: 7 }, "[", "null"]) {
      expect((await changesNothing(() => send("PUT", "/admin/api/site", body))).status).toBe(400);
    }
  });

  test("that aren't sent stay as they are, so that two people can each change something", async () => {
    await send("PUT", "/admin/api/site", { name: "Masjid Test", hijriShift: 1, quiet: 5 });
    await send("PUT", "/admin/api/site", { phone: "0123 456" });
    expect((await state()).site).toEqual({ name: "Masjid Test", address: "", phone: "0123 456", email: "", hijriShift: 1, ramadan: "", quiet: 5 });
  });

  test("are cut to length, and numbers out of range fall back", async () => {
    await send("PUT", "/admin/api/site", { name: "x".repeat(100), address: 5, hijriShift: 3, ramadan: "2027-02-30", quiet: 2.5 });
    expect((await state()).site).toMatchObject({ name: "x".repeat(60), address: "", hijriShift: 0, ramadan: "", quiet: 2 });
  });
});

describe("announcements", () => {
  test("can be added, changed and deleted", async () => {
    await send("POST", "/admin/api/notices", { ...EID, from: "2027-03-01", until: "2027-03-10" });
    const [added] = (await state()).notices;
    expect(added).toEqual({ ...EID, id: added!.id, from: "2027-03-01", until: "2027-03-10" });
    await send("PUT", `/admin/api/notices/${added!.id}`, { ...EID, title: "Eid prayer in the hall", from: "" });
    expect((await state()).notices).toEqual([{ ...EID, id: added!.id, title: "Eid prayer in the hall" }]);
    await send("DELETE", `/admin/api/notices/${added!.id}`);
    expect((await state()).notices).toEqual([]);
    // Someone else may still have it open.
    const late = await send("PUT", `/admin/api/notices/${added!.id}`, EID);
    expect(late.status).toBe(404);
    expect(await late.json()).toEqual({ error: "This announcement has been deleted since you opened it. Add it again to keep it." });
  });

  test.each<[string, object]>([
    ["no title", { ...EID, title: " " }],
    ["a first day that doesn't exist", { ...EID, from: "2027-02-30" }],
    ["a last day that isn't a date", { ...EID, until: "soon" }],
    ["a last day before the first", { ...EID, from: "2027-03-10", until: "2027-03-01" }],
  ])("%s is refused", async (_, body) => {
    const response = await changesNothing(() => send("POST", "/admin/api/notices", body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
  });

  test("added twice, because the first answer got lost, are there once", async () => {
    const plain = { title: "Eid prayer" };
    for (const notice of [EID, EID, plain, plain]) expect((await send("POST", "/admin/api/notices", notice)).status).toBe(200);
    expect((await state()).notices).toHaveLength(2);
    // Any difference makes it another announcement.
    for (const changes of [{ label: "Saturday" }, { body: "In the hall." }, { tv: "" }, { sky: "night" }, { from: "2027-03-01" }, { until: "2027-03-10" }]) {
      await send("POST", "/admin/api/notices", { ...EID, ...changes });
    }
    expect((await state()).notices).toHaveLength(8);
  });

  test("may run for a single day, and an unknown sky becomes the day sky", async () => {
    await send("POST", "/admin/api/notices", { title: "One day", sky: "green", from: "2027-03-01", until: "2027-03-01" });
    expect((await state()).notices).toMatchObject([{ title: "One day", sky: "day", label: "", body: "", tv: "" }]);
  });
});

test("every kind of write moves the version on by one, which is how open pages hear of it", async () => {
  await save([dayRow(MONDAY)]);
  await send("POST", "/admin/api/notices", EID);
  const { version, changes, notices } = await state();
  const id = notices[0]!.id;
  const writes: [string, string, unknown?][] = [
    ["POST", "/admin/api/days", { patches: [{ date: MONDAY, asr_jamaat: 860 }] }],
    ["POST", "/admin/api/undo", { id: changes[0]!.id + 1 }],
    ["PUT", "/admin/api/site", { name: "Masjid Test" }],
    ["POST", "/admin/api/notices", EID],
    ["PUT", `/admin/api/notices/${id}`, EID],
    ["DELETE", `/admin/api/notices/${id}`],
  ];
  for (const [i, [method, path, body]] of writes.entries()) {
    expect((await send(method, path, body)).status).toBe(200);
    expect((await times()).version, `${method} ${path}`).toBe(version + i + 1);
  }
  expect(await env.DB.prepare("SELECT value FROM settings WHERE key = 'version'").first("value")).toBe(String(version + writes.length));
});
