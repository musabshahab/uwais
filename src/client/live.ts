import { Timetable } from "../shared/day.ts";
import type { LivePayload, Payload } from "../shared/site.ts";
import { ukClock } from "../shared/times.ts";
import { $ } from "./dom.ts";

/** A difference this small is the network's delay, not a wrong clock. */
const CLOCK_SLACK = 5000;

/** How soon to ask again when the server couldn't be reached. After a power cut a TV is often up before the internet. */
const SOON = 20_000;

/** The timetable in the page, kept fresh from the server, and a clock that can be trusted. */
export class Live {
  payload: Payload;
  table: Timetable;
  /** How far this device's clock is behind the server's, in milliseconds. TVs are often set wrong. */
  private behind = 0;
  private busy = false;
  private again = 0;

  private onNews: (newBuild: boolean) => void;

  constructor(onNews: (newBuild: boolean) => void) {
    this.onNews = onNews;
    this.payload = JSON.parse($("data").textContent || "null") as Payload;
    this.table = new Timetable(this.payload);
  }

  now(): number {
    return Date.now() + this.behind;
  }

  clock(): { day: number; minutes: number } {
    return ukClock(this.now());
  }

  /** Asks for news now, every few minutes, and whenever the page is looked at again. */
  follow(minutes: number): void {
    const ask = (): void => void this.ask();
    ask();
    setInterval(ask, minutes * 6e4);
    addEventListener("online", ask);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) ask();
    });
    // When a device puts its own clock right, `behind` is wrong from that moment, so the server is asked at once.
    // Waking from sleep looks the same from here, which is why the jump itself says nothing about the time.
    let was = Date.now() - performance.now();
    setInterval(() => {
      const is = Date.now() - performance.now();
      if (Math.abs(is - was) > CLOCK_SLACK) ask();
      was = is;
    }, 1000);
  }

  private async ask(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.again);
    let answered = false;
    try {
      // Not Date.now(), which may jump while the answer is on its way.
      const sent = performance.now();
      const { version, build } = this.payload;
      const response = await fetch(`/api/times?have=${version}-${encodeURIComponent(build)}`);
      if (!response.ok) return;
      const news = (await response.json()) as (LivePayload & { same?: undefined }) | { same: true; now: number };
      const delay = (performance.now() - sent) / 2;
      // An answer from the offline store carries the time it was stored, not the time it is.
      const stored = response.headers.get("x-from-cache") === "1";
      answered = !stored;
      if (!stored) {
        const behind = news.now + delay - Date.now();
        // A slow answer says too little about what time it is.
        if (delay < CLOCK_SLACK) this.behind = Math.abs(behind) > CLOCK_SLACK ? behind : 0;
      }
      // The offline store can be older than this page.
      if (news.same || (stored && news.version <= version)) return;
      this.payload = news;
      this.table = new Timetable(news);
      this.onNews(!stored && news.build !== build);
    } catch {
      // No connection. The page already has the whole timetable.
    } finally {
      this.busy = false;
      if (!answered) this.again = window.setTimeout(() => void this.ask(), SOON);
    }
  }
}
