import type { DayTuple } from "./times.ts";

/** What the mosque can change about the site itself. */
export interface Site {
  name: string;
  address: string;
  phone: string;
  email: string;
  /** Days to move the Hijri date by, for when the moon is sighted earlier or later. */
  hijriShift: number;
  /** The first day of Ramadan, yyyy-mm-dd, when the moon decided on another than calculated, or else empty. */
  ramadan: string;
  /** Minutes the TV asks for silence once a jamaat, or Jumu’ah, starts. */
  quiet: number;
}

export const DEFAULT_SITE: Site = {
  name: "UWAIS Foundation",
  address: "",
  phone: "",
  email: "",
  hijriShift: 0,
  ramadan: "",
  quiet: 2,
};

export type NoticeSky = "dawn" | "day" | "sunset" | "night";

export interface Notice {
  id: number;
  /** A few words over the picture, such as when it happens. */
  label: string;
  title: string;
  body: string;
  /** One line for the TV. Empty uses the title. */
  tv: string;
  sky: NoticeSky;
  /** First and last day to show it, yyyy-mm-dd, or null for no limit. */
  from: string | null;
  until: string | null;
}

/** The most characters an announcement's text can have. */
export const MAX_NOTICE = 2000;

/** Everything a public page needs, written into the page and served at /api/times. */
export interface Payload {
  version: number;
  build: string;
  site: Site;
  notices: Notice[];
  days: DayTuple[];
}

/** /api/times also carries the server's clock, because many TVs have theirs set wrong. */
export type LivePayload = Payload & { now: number };
