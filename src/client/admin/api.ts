/** Talking to /admin/api, and telling a lost sign-in apart from a refusal. */

import type { Problem } from "../../shared/check.ts";
import type { Notice, Site } from "../../shared/site.ts";
import type { DayPatch, DayTuple } from "../../shared/times.ts";

export interface Change {
  id: number;
  at: string;
  who: string;
  what: string;
  added: number;
  changed: number;
  undone_at: string | null;
}

export interface State {
  who: string;
  version: number;
  days: DayTuple[];
  site: Site;
  notices: Notice[];
  changes: Change[];
}

export class SignedOut extends Error {
  override message = "Your sign-in has run out. Reload the page to sign in again.";
}

/** The server said no, in words meant for the person. */
export class Refused extends Error {
  readonly problems: Problem[];
  constructor(message: string, problems: Problem[] = []) {
    super(message);
    this.problems = problems;
  }
}

async function call<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: object): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "XMLHttpRequest" };
  if (body) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`/admin/api/${path}`, { method, headers, cache: "no-store", redirect: "manual", body: body ? JSON.stringify(body) : null });
  } catch {
    if (!navigator.onLine) throw new Refused("This device is offline, so nothing was saved. Connect to the internet and try again.");
    // The answer may have been lost after the save, so this can't say that nothing was saved. Saving twice does no harm, not even a new announcement.
    throw new Refused("The website can’t be reached just now. What you typed is still here. Try again in a minute.");
  }
  // Cloudflare Access answers an expired sign-in with a redirect or a page of its own, never with JSON.
  const json = response.headers.get("content-type")?.includes("application/json");
  if (!json && response.status >= 500) throw new Refused("The website isn’t answering just now. Try again in a minute.");
  if (!json) throw new SignedOut();
  const answer = (await response.json().catch(() => null)) as (T & { error?: string; problems?: Problem[] }) | null;
  if (!answer) throw new SignedOut();
  if (!response.ok) throw new Refused(answer.error ?? "That didn’t work. Try again in a minute.", answer.problems);
  return answer;
}

export const readState = (): Promise<State> => call("GET", "state");
export const saveDays = (what: string, patches: DayPatch[]): Promise<{ added: number; changed: number; same: number }> => call("POST", "days", { what, patches });
export const undo = (id: number): Promise<unknown> => call("POST", "undo", { id });
export const saveSite = (changed: Partial<Site>): Promise<Site> => call("PUT", "site", changed);
export const saveNotice = (id: number | null, notice: Omit<Notice, "id">): Promise<unknown> => (id == null ? call("POST", "notices", notice) : call("PUT", `notices/${id}`, notice));
export const deleteNotice = (id: number): Promise<unknown> => call("DELETE", `notices/${id}`);
