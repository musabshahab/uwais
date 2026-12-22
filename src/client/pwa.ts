/** Makes the site work offline, and offers to install it as an app. */

/** Chromium's event, which the standard types don't know. */
interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

export function startApp(): void {
  // Without the service worker the site still works, only not offline.
  if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(console.warn);

  const button = document.getElementById("install");
  if (button) {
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

  // Only iPhones and iPads have `standalone`: false in the browser, true when opened from the home screen.
  const help = document.getElementById("install-ios");
  if (help && (navigator as { standalone?: boolean }).standalone === false) help.hidden = false;
}
