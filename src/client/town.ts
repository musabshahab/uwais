/** The skyline: hills, a far row of roofs, houses and trees, and the masjid in the middle. */

/** Always the same "random" numbers, so the town looks the same on every visit. */
export function dice(seed: number): () => number {
  let n = seed;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}

/** A slender tree from the ground up and back, 76 high. A round crown on a trunk would look like a head. */
const CYPRESS = "l.3 -7c-5.5 -2 -7.5 -12 -6.1 -26c1.6 -17 4.8 -30 8.2 -43c2.6 14 5.8 26 7.2 42c1.2 15 -.8 25 -6.3 27l.3 7Z";

export function town(): string {
  const roll = dice(7);
  const hills = "M0 160V100C200 70 340 92 540 98S880 58 1100 72s360 40 580 22 360-30 520-8V160Z";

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
