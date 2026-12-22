/** What the server last said, and who wants to know when it changes. */

import { DEFAULT_SITE, type Notice, type Site } from "../../shared/site.ts";
import { unpack, type DayRow } from "../../shared/times.ts";
import { readState, Refused, type Change } from "./api.ts";

export const store = {
  who: "",
  days: new Map<string, DayRow>(),
  site: DEFAULT_SITE as Site,
  notices: [] as Notice[],
  changes: [] as Change[],
};

const watchers: (() => void)[] = [];
export const onLoad = (watcher: () => void): void => void watchers.push(watcher);

let version = -1;

/** Reads everything again. With `onlyNews` nothing is drawn again unless something was saved since, here or by someone else. */
export async function load(onlyNews = false): Promise<void> {
  const state = await readState();
  if (onlyNews && state.version === version) return;
  version = state.version;
  store.who = state.who;
  store.days = new Map(state.days.map((t) => [t[0], unpack(t)]));
  store.site = state.site;
  store.notices = state.notices;
  store.changes = state.changes;
  for (const watcher of watchers) watcher();
}

/** The server refuses what this page allowed only when someone else has changed the times since. So look again. */
export async function loadAfter(error: unknown): Promise<boolean> {
  return error instanceof Refused && load().then(() => true, () => false);
}
