/** The Share button of phones and tablets: opens the device's own share menu with the address of this page. */
export function startSharing(): void {
  const button = document.getElementById("share");
  if (!button) return;
  // The browsers inside some apps have no share menu, and very old ones can't copy either.
  if (!("share" in navigator) && !("clipboard" in navigator)) return void (button.hidden = true);

  button.addEventListener("click", () => {
    // Another day than today is the plain home page here. Only the address goes along: some apps on iPhones drop it when they also get words.
    const { href: url } = document.querySelector<HTMLLinkElement>("link[rel=canonical]")!;
    if (!("share" in navigator)) return void copy(url);
    // Closing the menu without sharing also ends here, and so does a second tap while it opens. Neither needs an answer.
    navigator.share({ url }).catch((error: Error) => {
      if (error.name !== "AbortError" && error.name !== "InvalidStateError") void copy(url);
    });
  });
}

async function copy(url: string): Promise<void> {
  const said = document.createElement("p");
  said.className = "said";
  said.setAttribute("role", "status");
  document.body.append(said);
  said.textContent = await navigator.clipboard.writeText(url).then(() => "Link copied", () => url);
  setTimeout(() => said.remove(), 4000);
}
