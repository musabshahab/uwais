/**
 * Draws the app's icons and the link-preview picture into public/, from the logo in public/logo.svg.
 * Run it with `node scripts/make-icons.ts` after changing the logo or anything here, and commit what it makes.
 */

import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Timetable } from "../src/shared/day.ts";
import { rgb, skyAt } from "../src/shared/sky.ts";

const PUBLIC = new URL("../public/", import.meta.url);

const logo = await readFile(new URL("logo.svg", PUBLIC), "utf8");

/* ---------- the link-preview picture ---------- */

// The site's own sky, a quarter of an hour after an equinox Maghrib.
const day = new Timetable({ days: [] }).day(Date.UTC(2027, 2, 20));
const dusk = skyAt(day, day.at[4]! + 14).map(rgb);

const LAND = "#100f34";
const HILLS = "#5a2f62";
const SUN = "#ffeab8";
const LAMP = "#ffcf86";

/**
 * The masjid of the site's skyline, with a taller dome and a shorter hall.
 * Drawn on the skyline's own scale: the ground is at y = 160 and the minaret's tip at y = 4.
 */
const HALL = "M866 118H984V160H866Z M861 112H989V119H861Z M889 103H961V113H889Z";
const DOME = "M890 104C879 73 904 56 925 38C946 56 971 73 960 104Z M923.3 21H926.7V40H923.3Z";
const MINARET = "M999 46H1017V160H999Z M995 40H1021V47H995Z M1001 27H1015V41H1001Z M999 27.5C999 18 1005 13 1008 4C1011 13 1017 18 1017 27.5Z";
const DOOR = "M915 160V135C915 128 921 124 925 120C929 124 935 128 935 135V160Z";

/** A row of houses with chimneys, on the same scale as the masjid. */
function houses(from: number, widths: number[]): string {
  let walls = "", windows = "", x = from;
  widths.forEach((w, i) => {
    const top = 126 - (i % 3) * 3;
    walls += `M${x} 160V${top}L${x + 9} ${top - 17}H${x + w - 9}L${x + w} ${top}V160Z M${x + w - 20} ${top - 10}V${top - 27}H${x + w - 11}V${top - 10}Z `;
    for (let n = 0; n < 3; n++) if ((i * 2 + n * 3) % 4 < 2) windows += `M${x + 11 + n * 22} ${top + 8}h8v10h-8Z `;
    x += w;
  });
  return `<path fill="${LAND}" d="${walls}"/><path fill="${LAMP}" opacity=".85" d="${windows}"/>`;
}

/**
 * The logo alone, with no words: WhatsApp often shows only the square in the middle, as small as a thumbnail, and puts
 * the name beside it. So the logo stays inside that square, and the sun and the masjid are for apps that show it all.
 */
function linkPreview(): string {
  const horizon = 584, scale = 1.1, left = 1035 - 941 * scale;
  return `<!doctype html><style>
body{margin:0}
.sky{position:absolute;inset:0}
div{position:absolute;left:375px;top:32px}
div svg{width:450px;height:450px}
</style>
<svg class="sky" viewBox="0 0 1200 630" width="1200" height="630">
<defs><linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${horizon}">${
  dusk.map((colour, i) => `<stop offset="${[0, 0.4, 0.65, 0.85, 1][i]}" stop-color="${colour}"/>`).join("")}</linearGradient>
<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="165" cy="484" r="160"><stop offset=".35" stop-color="#ffb35c" stop-opacity=".7"/><stop offset=".6" stop-color="#ff8f5a" stop-opacity=".28"/><stop offset="1" stop-color="#f0755f" stop-opacity="0"/></radialGradient></defs>
<path fill="url(#sky)" d="M0 0H1200V630H0Z"/><path fill="url(#glow)" d="M0 0H1200V630H0Z"/>
<circle fill="${SUN}" cx="165" cy="484" r="66"/>
<path fill="${HILLS}" d="M0 508C160 462 330 486 520 506S880 454 1010 470s140 20 190 8V630H0Z"/>
<path fill="${LAND}" d="M0 ${horizon - 1}H1200V630H0Z"/>
<g transform="translate(${left} ${horizon - 160 * scale}) scale(${scale})">${houses(-14, [78, 84, 76, 80, 76, 86, 74, 82, 78, 80, 76])}${houses(1064, [80, 74])}<path fill="${LAND}" d="${HALL} ${DOME} ${MINARET}"/><path fill="${LAMP}" d="${DOOR}"/></g>
</svg>
<div>${logo}</div>`;
}

/* ---------- drawing them ---------- */

const browser = await chromium.launch();

async function picture(name: string, html: string, width: number, height: number, transparent = false): Promise<void> {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html);
  await page.screenshot({ path: new URL(`icons/${name}`, PUBLIC).pathname, omitBackground: transparent });
  await page.close();
}

/** The logo alone, taking up this share of a square. Without a background the logo's own white edge shows. */
const alone = (share: number, background = "transparent"): string =>
  `<style>body{margin:0;height:100vh;display:grid;place-items:center;background:${background}}svg{width:${share * 100}vw;height:${share * 100}vw}</style>${logo}`;

await picture("logo-192.png", alone(1), 192, 192, true);
await picture("logo-512.png", alone(1), 512, 512, true);
// Android may cut this one to a circle, so the logo stays inside the middle four fifths.
await picture("logo-maskable-512.png", alone(0.8, "#fff"), 512, 512);
await picture("logo-180.png", alone(0.94, "#fff"), 180, 180);
await picture("link-preview.png", linkPreview(), 1200, 630);

await browser.close();
