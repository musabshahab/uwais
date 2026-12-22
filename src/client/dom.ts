/** An element that the page is known to have. */
export function $<T extends Element = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`The page has no #${id}`);
  return found as Element as T;
}

/** Writes text only when it changed, so nothing is laid out again for no reason. */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

const written = new WeakMap<Element, string>();
export function setHtml(el: Element, html: string): void {
  if (written.get(el) === html) return;
  written.set(el, html);
  el.innerHTML = html;
}

export const stillness = matchMedia("(prefers-reduced-motion: reduce)");
