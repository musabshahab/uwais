/** One field of a form: its name, a line of help, and the box itself. */

import { escape } from "../../shared/html.ts";

interface Field {
  name: string;
  label: string;
  help?: string;
  value: string;
  /** What else the box needs, such as its type or the most it takes. */
  attributes?: string;
  /** Makes it a box for several lines. */
  rows?: number;
}

export function field({ name, label, help, value, attributes = "", rows }: Field): string {
  const id = `field-${name}`, own = `id="${id}" name="${name}" ${attributes}${help ? ` aria-describedby="${id}-help"` : ""}`;
  return `<div class="field"><label for="${id}">${label}</label>${help ? `<small id="${id}-help">${help}</small>` : ""}${
    rows ? `<textarea ${own} rows="${rows}">${escape(value)}</textarea>` : `<input ${own} value="${escape(value)}">`}</div>`;
}
