/** Makes the site work offline, and offers to install it as an app. */

/** Chromium's event, which the standard types don't know. */
interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

export function startApp(): void {
  // Without the service worker the site still works, only not offline.
  if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(console.warn);

  const button = document.getElementById("install");
  if (!button) return;

  // Only iPhones and iPads have `standalone`: false in the browser, true when opened from the home screen.
  if ((navigator as { standalone?: boolean }).standalone === false) {
    // Before version 15.4 they can't show the card that the button opens.
    button.hidden = !("HTMLDialogElement" in window);
    button.addEventListener("click", showSteps);
    return;
  }

  let offer: InstallOffer | undefined;
  addEventListener("beforeinstallprompt", (event) => {
    // Our own button takes the place of the browser's banner.
    event.preventDefault();
    offer = event as InstallOffer;
    button.hidden = false;
  });
  button.addEventListener("click", () => {
    // An offer can be used once. If it is turned down the browser makes another, and the button comes back.
    button.hidden = true;
    void offer?.prompt();
  });
  addEventListener("appinstalled", () => (button.hidden = true));
}

/* ---------- iPhones and iPads, where only the visitor can install a site ---------- */

const icon = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const LINES = icon("M5 7h14M5 12h14M5 17h14");
const DOTS = icon("M4.7 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0M11.2 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0M17.7 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0");
const SHARE = icon("M8 9.5H6.5A1.5 1.5 0 0 0 5 11v8.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V11a1.5 1.5 0 0 0-1.5-1.5H16M12 15V3M8.5 6.3 12 2.8l3.5 3.5");
const PLUS = icon("M7.5 3.5h9a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4zM12 8v8M8 12h8");

/** What to tap. Safari on iPhones moved its Share button in versions 26 and 27, and put more behind View More. */
function steps(agent: string): string {
  // The number of the system itself has stood still since version 18. Browsers other than Safari don't give this one.
  const safari = Number(/ Version\/(\d+)/.exec(agent)?.[1] ?? 0), phone = agent.includes("iPhone");
  // The home page has a Share button of its own, so this says where the right one is.
  const share = phone && safari >= 26 ? "In the menu, tap <b>Share</b>." : `Tap ${safari ? "Safari" : "your browser"}’s own <b>Share</b> button.`;
  const list = [[SHARE, share], [PLUS, `${safari >= 26 ? "Tap <b>View More</b>, then" : "Scroll down and tap"} <b>Add to Home Screen</b>.`]];
  if (phone && safari >= 27) list.unshift([LINES, "Tap the three lines to the left of the web address."]);
  else if (phone && safari === 26) list.unshift([DOTS, "Tap the three dots by the web address, unless you can already see Safari’s own Share button."]);
  // It hides them as the page is scrolled, and the button that opens this is at the bottom.
  const hidden = phone && safari ? "<p>If Safari’s buttons are hidden, tap the web address first.</p>" : "";
  return `${hidden}<ol>${list.map(([picture, words]) => `<li>${picture}<span>${words}</span></li>`).join("")}</ol>`;
}

function showSteps(): void {
  const card = document.createElement("dialog");
  card.className = "install";
  card.setAttribute("aria-labelledby", "install-title");
  card.innerHTML = `<div><h2 id="install-title">Add this to your home screen</h2>${steps(navigator.userAgent)}<button type="button">Done</button></div>`;
  card.addEventListener("click", ({ target }) => {
    if (target === card || target instanceof HTMLButtonElement) card.close();
  });
  card.addEventListener("close", () => card.remove());
  document.body.append(card);
  card.showModal();
}
