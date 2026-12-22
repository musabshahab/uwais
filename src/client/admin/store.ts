/** What the server last said, and who wants to know when it changes. */

import { plan } from "../../shared/check.ts";
import { DEFAULT_SITE, type Notice, type Site } from "../../shared/site.ts";
import { FIELDS, unpack, type DayPatch, type DayRow } from "../../shared/times.ts";
import { readState, Refused, type Change } from "./api.ts";
import { fellBehind, reconnected } from "./notes.ts";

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
let asked = 0;

/** Reads everything again. With `onlyNews` nothing is drawn again unless something was saved since, here or by someone else. */
export async function load(onlyNews = false): Promise<void> {
  const mine = ++asked, state = await readState();
  reconnected();
  // The server may have written this before something that has been saved, or read, in the meantime.
  if (mine !== asked) return;
  if (onlyNews && state.version === version) return;
  version = state.version;
  store.who = state.who;
  store.days = new Map(state.days.map((t) => [t[0], unpack(t)]));
  store.site = state.site;
  store.notices = state.notices;
  store.changes = state.changes;
  for (const watcher of watchers) watcher();
}

interface Save<T> {
  send: () => Promise<T>;
  /** Looks for the change in what was just read. */
  isSaved: () => boolean;
  /** Runs as soon as it is sure to be saved, to put away what was typed. There is no answer when that got lost. */
  settled?: (answer?: T) => void;
}

/**
 * Saves something and reads everything again. Fails only when it wasn’t saved, or when nobody can tell.
 *
 * What the server said isn’t the last word: its answer can get lost after the save, and a second try is then refused.
 * So after a failure `isSaved` decides. Not being able to read everything again is never told as a failure to save.
 */
export async function saveAndLoad<T>({ send, isSaved, settled }: Save<T>): Promise<T | undefined> {
  let answer: T | undefined, failed: Refused | undefined;
  try {
    answer = await send();
    settled?.(answer);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    failed = error;
  }
  try {
    // After a refusal too: the server refuses what this page allowed only when someone has changed something since.
    await load();
  } catch (error) {
    if (failed) throw failed;
    fellBehind(error, load);
  }
  if (failed) {
    if (!isSaved()) throw failed;
    settled?.();
  }
  return answer;
}

/** Whether the timetable has these times. */
export const holds = (patches: readonly DayPatch[]): boolean =>
  patches.every((p) => FIELDS.every((f) => p[f] === undefined || p[f] === store.days.get(p.date)?.[f]));

/** Puts times that were saved into the timetable, so that this page shows them even if it can’t read everything again. */
export function keep(patches: readonly DayPatch[]): void {
  asked++;
  const { rows } = plan(store.days, patches);
  store.days = new Map([...store.days.values(), ...rows].map((r) => [r.date, r] as const).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** For when typed work is thrown away: what the page then shows as saved had better be so. */
export const catchUp = (): Promise<void> => load(true).catch((error: unknown) => fellBehind(error, load));
