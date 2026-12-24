/**
 * Keeps the site working without a connection. vite-plugin-sw.ts compiles this to /sw.js.
 *
 * Each version of the site has its own store, filled in full before that version takes over.
 * A page is only ever stored after the files it names, so what is stored always works on its own.
 */

export {};

declare const self: ServiceWorkerGlobalScope;

/** Written in by vite-plugin-sw.ts: this version of the site, and the files its pages are made of. */
declare const __BUILD__: string;
declare const __FILES__: string[];

const STORE = `site-${__BUILD__}`;
const FILES = __FILES__;
const PAGES = ["/", "/timetable", "/ramadan", "/tv"];
const TIMES = "/api/times";

/** The longest anyone waits for the network, in milliseconds, before they get the stored copy. */
const PATIENCE = 4000;

/* ---------- a new version arrives ---------- */

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));

async function install(): Promise<void> {
  try {
    const store = await caches.open(STORE), keep: Keep = (path, answer) => store.put(path, answer);
    await Promise.all(FILES.map((file) => fetchFile(store, file, keep)));
    await Promise.all(PAGES.map(async (path) => {
      const page = await ask(path);
      if (!isPlain(page)) throw new Error(`${path} can’t be stored`);
      await fetchNamed(store, page.clone(), keep);
      await keep(path, page);
    }));
  } catch (error) {
    // The version before stays in charge with its own full store, and the browser tries again later.
    await caches.delete(STORE);
    throw error;
  }
  await self.skipWaiting();
}

async function activate(): Promise<void> {
  // A page of the version before may still be open, above all a TV, and the server no longer has its files.
  // So the newest of the old stores is kept until the next release. Stores are listed oldest first.
  const old = (await caches.keys()).filter((name) => name !== STORE);
  await Promise.all(old.slice(0, -1).map((name) => caches.delete(name)));
  await self.clients.claim();
}

/* ---------- a page asks for something ---------- */

self.addEventListener("fetch", (event) => {
  const { request } = event, { origin, pathname } = new URL(request.url);
  // A TV may have been set to /tv/, which is the same page.
  const path = pathname.replace(/(.)\/$/, "$1");
  if (request.method !== "GET" || origin !== self.location.origin || /^\/(admin|cdn-cgi)(\/|$)/.test(path)) return;

  if (path.startsWith("/assets/") || path.startsWith("/icons/") || FILES.includes(path)) event.respondWith(storedFirst(event, path));
  else if (path === TIMES) event.respondWith(freshFirst(event, freshTimes(event), () => stored(TIMES)));
  else if (request.mode !== "navigate") return;
  else if (PAGES.includes(path)) event.respondWith(freshFirst(event, freshPage(event, path), async () => (await stored(path)) ?? stored("/")));
  else event.respondWith(fetch(request).catch(async (error: unknown) => (await stored("/")) ?? Promise.reject(error)));
});

const stored = async (path: string): Promise<Response | undefined> => (await caches.open(STORE)).match(path);

/** The network's answer if it comes in time, or else the stored one. */
async function freshFirst(event: FetchEvent, fresh: Promise<Response>, old: () => Promise<Response | undefined>): Promise<Response> {
  const quiet = fresh.catch(() => undefined);
  // An answer that is too late for this page is still stored for the next one.
  event.waitUntil(quiet);
  const inTime = await Promise.race([quiet, new Promise<undefined>((resolve) => setTimeout(resolve, PATIENCE))]);
  return inTime ?? (await old()) ?? fresh;
}

/** Built files change their name when they change, so a stored copy is never out of date. */
async function storedFirst(event: FetchEvent, path: string): Promise<Response> {
  // Looking in every store finds the files of a page that was open before the last release.
  const file = (await stored(path)) ?? (await caches.match(path));
  if (file) return file;
  const fresh = await fetch(event.request);
  if (isPlain(fresh)) event.waitUntil(put(path, fresh.clone()));
  return fresh;
}

async function freshPage(event: FetchEvent, path: string): Promise<Response> {
  const page = await ask(event.request);
  if (!isPlain(page)) return page;
  const store = await caches.open(STORE);
  // On a full device, where browsers fail in many ways, the page still works, only not offline.
  let full = false;
  const keep: Keep = (name, answer) => store.put(name, answer).catch(() => void (full = true));
  // After a release a page names files that this store doesn't have. Without them it would be blank or
  // frozen, so if they can't be fetched this fails and the stored page is shown instead.
  await fetchNamed(store, page.clone(), keep);
  // A page asked for with ?date= shows another day than the plain page does.
  if (!full && !new URL(event.request.url).search) await keep(path, page.clone());
  return page;
}

async function freshTimes(event: FetchEvent): Promise<Response> {
  const times = await ask(event.request);
  if (isPlain(times)) event.waitUntil(storeTimes(times.clone()));
  return times;
}

/* ---------- storing ---------- */

/** Asks the server. Throws when it is in trouble, because then the stored copy is the better answer. */
async function ask(what: Request | string): Promise<Response> {
  const answer = await fetch(what, typeof what === "string" ? { cache: "no-cache" } : undefined);
  if (answer.status >= 500 || answer.status === 429) throw new Error(`The server answered ${answer.status}`);
  return answer;
}

/** Whether this is this site's own answer, and not an error, a redirect or a sign-in page. */
const isPlain = (answer: Response): boolean => answer.status === 200 && answer.type === "basic" && !answer.redirected;

async function put(path: string, answer: Response): Promise<void> {
  await (await caches.open(STORE)).put(path, answer);
}

type Keep = (path: string, answer: Response) => Promise<void>;

/** Fetches and keeps a file that isn't stored yet. Throws when the server doesn't have it. */
async function fetchFile(store: Cache, path: string, keep: Keep): Promise<void> {
  if (await store.match(path)) return;
  const file = await ask(path);
  if (!isPlain(file)) throw new Error(`${path} can’t be stored`);
  await keep(path, file);
}

/** The same for every file that a page names. */
async function fetchNamed(store: Cache, page: Response, keep: Keep): Promise<void> {
  const named = (await page.text()).match(/(?:src|href)="\/assets\/[^"]+/g) ?? [];
  await Promise.all(named.map((attribute) => fetchFile(store, attribute.slice(attribute.indexOf("/")), keep)));
}

/** Stores a full answer. The short one, which only says that nothing has changed, is no use later. */
async function storeTimes(times: Response): Promise<void> {
  const text = await times.text();
  if ("same" in (JSON.parse(text) as object)) return;
  // The header tells the page not to set its clock by an answer from hours ago.
  await put(TIMES, new Response(text, { headers: { "content-type": "application/json", "x-from-cache": "1" } }));
}
