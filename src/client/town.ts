/** The skyline: hills, a far row of roofs, houses and trees, and the masjid in the middle. */

/** Always the same "random" numbers, so the town looks the same on every visit. */
export function dice(seed: number): () => number {
  let n = seed;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}

/** A slender tree from the ground up and back, 76 high. A round crown on a trunk would look like a head. */
const CYPRESS = "l.3 -7c-5.5 -2 -7.5 -12 -6.1 -26c1.6 -17 4.8 -30 8.2 -43c2.6 14 5.8 26 7.2 42c1.2 15 -.8 25 -6.3 27l.3 7Z";

/** The line of the hills, from left to right: a place, and then for every curve two handles and the next place. */
const HILLS = [[0, 100], [200, 70], [340, 92], [540, 98], [740, 104], [880, 58], [1100, 72], [1320, 86], [1460, 112], [1680, 94], [1900, 76], [2040, 64], [2200, 86]] as const;

/** How high the hills stand above the land at one place, on a page this wide with a town this high. All in CSS pixels. */
export function hillsAt(x: number, width: number, high: number): number {
  // The town's picture covers the width from its middle: see preserveAspectRatio.
  const scale = Math.max(width / 2200, high / 160), at = Math.min(2199, Math.max(1, 1100 + (x - width / 2) / scale));
  let i = 0;
  while (HILLS[i + 3]![0] < at) i += 3;
  const on = (axis: 0 | 1, t: number): number => {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => HILLS[i + k]![axis]) as [number, number, number, number], u = 1 - t;
    return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
  };
  let lo = 0, hi = 1;
  for (let n = 0; n < 20; n++) {
    const t = (lo + hi) / 2;
    if (on(0, t) < at) lo = t;
    else hi = t;
  }
  return (160 - on(1, lo)) * scale;
}

export function town(): string {
  const roll = dice(7);
  const [start, ...curves] = HILLS.map((place) => place.join(" "));
  const hills = `M0 160L${start}C${curves.join(" ")}V160Z`;

  let far = "";
  for (let x = -20; x < 2220; ) {
    const w = 26 + roll() * 30, h = 26 + roll() * 20, gable = 8 + roll() * 8;
    far += `M${x} 160V${160 - h}l${w / 2} ${-gable}l${w / 2} ${gable}V160Z`;
    if (roll() > 0.55) far += `M${x + w * 0.2} ${160 - h}v${-gable - 5}h5v${gable + 5}Z`;
    x += w - 1;
  }

  let near = "", windows = "";
  const street = (from: number, to: number): void => {
    for (let x = from; x < to; ) {
      const w = 66 + Math.round(roll() * 26), top = 160 - 34 - Math.round(roll() * 6);
      near += `M${x} 160V${top}L${x + 9} ${top - 17}H${x + w - 9}L${x + w} ${top}V160Z M${x + w - 20} ${top - 10}v-19h9v19Z`;
      for (let i = 0; i < Math.floor(w / 22); i++) {
        for (const y of [top + 7, top + 24]) if (roll() > 0.45) windows += `M${x + 9 + i * 22} ${y}h8v10h-8Z`;
      }
      x += w + (roll() > 0.75 ? 26 : 0);
    }
  };
  street(-10, 930);
  street(1290, 2220);

  const cypress = (x: number, s: number): void => {
    near += `M${x - 1.8 * s} 160` + CYPRESS.replace(/-?[\d.]+/g, (n) => (Number(n) * s).toFixed(2));
  };
  // In the gaps between the houses, and on both sides of the masjid. In front of a house or behind one they would only be a bump.
  for (const [x, size] of [[633, 0.72], [1003, 0.86], [1245, 0.74], [1265, 0.94], [1616, 0.76]] as const) cypress(x, size);

  const masjid =
    "M838 160V108H1012V160Z M834 108h182v-6H834Z" + // the hall
    "M886 102v-9h78v9Z M888 93C880 66 902 50 925 36C948 50 970 66 962 93Z M924 37v-14h2v14Z" + // the dome on its drum
    "M1024 160V44h16V160Z M1020 44h24v-5h-24Z M1026 39V26h12v13Z M1025 26C1025 17 1029 13 1032 6C1035 13 1039 17 1039 26Z"; // the minaret
  const arches = [850, 872, 960, 982].map((x) => `M${x} 150v-22c0-6 4-9 7-12c3 3 7 6 7 12v22Z`).join("");
  const lights = `${arches}M914 160v-32c0-9 6-13 11-18c5 5 11 9 11 18v32Z M1029 37v-7h6v7Z`;

  return `<path class="t-far" d="${hills}"/><path class="t-mid" d="${far}"/><path class="t-near" d="${near}"/><path class="t-lit" d="${windows}"/>` +
    `<g transform="translate(184)"><path class="t-near" d="${masjid}"/><path class="t-lit" d="${lights}"/></g>`;
}
