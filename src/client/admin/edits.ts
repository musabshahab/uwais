/** The hand edits that are not saved yet. They live here, not in the boxes, so they survive a change of month. */

import type { Problem } from "../../shared/check.ts";
import { FIELDS, isFriday, toMs, type DayPatch, type DayRow, type Field, type Minutes } from "../../shared/times.ts";

type Values = Partial<Record<Field, Minutes>>;

export interface Unread {
  date: string;
  field: Field;
  text: string;
}

export class Edits {
  private values = new Map<string, Values>();
  private unread = new Map<string, Unread>();
  private readonly saved: () => ReadonlyMap<string, DayRow>;

  constructor(saved: () => ReadonlyMap<string, DayRow>) {
    this.saved = saved;
  }

  was(date: string, field: Field): Minutes | null {
    return this.saved().get(date)?.[field] ?? null;
  }

  now(date: string, field: Field): Minutes | null {
    return this.values.get(date)?.[field] ?? this.was(date, field);
  }

  changed(date: string, field: Field): boolean {
    return this.values.get(date)?.[field] !== undefined;
  }

  /** Text that could not be read as a time stays in its box until it is put right. */
  textIn(date: string, field: Field): string | null {
    return this.unread.get(`${date} ${field}`)?.text ?? null;
  }

  put(date: string, field: Field, value: Minutes | null): void {
    this.unread.delete(`${date} ${field}`);
    const { [field]: _, ...rest } = this.values.get(date) ?? {};
    const next: Values = value == null || value === this.was(date, field) ? rest : { ...rest, [field]: value };
    if (Object.keys(next).length) this.values.set(date, next);
    else this.values.delete(date);
  }

  putUnread(date: string, field: Field, text: string): void {
    this.put(date, field, null);
    this.unread.set(`${date} ${field}`, { date, field, text });
  }

  /** Drops the edits that the timetable now holds anyway, after a save here or by someone else. */
  settle(): void {
    for (const [date, values] of [...this.values]) for (const f of FIELDS) if (values[f] !== undefined) this.put(date, f, values[f]);
  }

  clear(): void {
    this.values.clear();
    this.unread.clear();
  }

  get patches(): DayPatch[] {
    return [...this.values].map(([date, values]) => ({ date, ...values })).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  get unreadBoxes(): Unread[] {
    return [...this.unread.values()];
  }

  get size(): number {
    let n = this.unread.size;
    for (const values of this.values.values()) n += Object.keys(values).length;
    return n;
  }

  get dates(): string[] {
    return [...new Set([...this.values.keys(), ...[...this.unread.values()].map((u) => u.date)])].sort();
  }

  /** Whether a day has times, saved or typed. */
  has(date: string): boolean {
    return this.saved().has(date) || this.values.has(date);
  }

  /* ---------- using one jamaat time for the days after it ---------- */

  /** The days after `date`, up to and with `until`, that a time can be copied to. */
  after(date: string, field: Field, until: string): string[] {
    const known = [...new Set([...this.saved().keys(), ...this.values.keys()])].sort();
    return known.filter((d) => d > date && d <= until && (field !== "jumuah" || isFriday(toMs(d))));
  }

  /**
   * How long the old time goes on after `date`: the last day before the jamaat time next changes.
   * Null when the very next day already has a time of its own.
   */
  oldTimeUntil(date: string, field: Field, old: Minutes | null): string | null {
    let last: string | null = null;
    for (const d of this.after(date, field, "9999-12-31")) {
      const value = this.now(d, field);
      if (value !== old && value !== this.was(date, field)) break;
      last = d;
    }
    return last;
  }
}

export interface Group {
  level: Problem["level"];
  text: string;
  dates: string[];
  field: Field;
}

/** The same problem on many days becomes one line. Errors come first. */
export function groupProblems(problems: readonly Problem[]): Group[] {
  const groups = new Map<string, Group>();
  for (const p of problems) {
    const key = p.level + p.text, group = groups.get(key);
    if (group) group.dates.push(p.date);
    else groups.set(key, { level: p.level, text: p.text, dates: [p.date], field: p.field });
  }
  return [...groups.values()].sort((a, b) => Number(b.level === "error") - Number(a.level === "error"));
}
