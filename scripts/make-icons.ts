/**
 * Draws the app's icons and the link-preview picture into public/.
 * Run it with `node scripts/make-icons.ts` after changing anything here, and commit what it makes.
 */

import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Timetable } from "../src/shared/day.ts";
import { rgb, skyAt } from "../src/shared/sky.ts";

const PUBLIC = new URL("../public/", import.meta.url);
const FONT = new URL("../node_modules/@fontsource-variable/ysabeau-office/files/ysabeau-office-latin-wght-normal.woff2", import.meta.url);

// The site's own sky, a quarter of an hour after an equinox Maghrib.
const day = new Timetable({ days: [] }).day(Date.UTC(2027, 2, 20));
const dusk = skyAt(day, day.at[4]! + 14).map(rgb);

const LAND = "#100f34";
const HILLS = "#5a2f62";
const SUN = "#ffeab8";
const LAMP = "#ffcf86";

/**
 * The masjid of the site's skyline, with a taller dome and a shorter hall so that it still reads at 32 px.
 * Drawn on the skyline's own scale: the ground is at y = 160 and the minaret's tip at y = 4.
 * The walls go a little below the ground, which is not quite level.
 */
const HALL = "M866 118H984V168H866Z M861 112H989V119H861Z M889 103H961V113H889Z";
const DOME = "M890 104C879 73 904 56 925 38C946 56 971 73 960 104Z M923.3 21H926.7V40H923.3Z";
const MINARET = "M999 46H1017V168H999Z M995 40H1021V47H995Z M1001 27H1015V41H1001Z M999 27.5C999 18 1005 13 1008 4C1011 13 1017 18 1017 27.5Z";
const DOOR = "M915 160V135C915 128 921 124 925 120C929 124 935 128 935 135V160Z";
const MASJID_MIDDLE = 941;

const round = (n: number): number => Math.round(n * 10) / 10;

const masjid = (middle: number, ground: number, scale: number): string =>
  `<g transform="translate(${round(middle - MASJID_MIDDLE * scale)} ${round(ground - 160 * scale)}) scale(${scale})">` +
  `<path fill="${LAND}" d="${HALL} ${DOME} ${MINARET}"/><path fill="${LAMP}" d="${DOOR}"/></g>`;

const sky = (horizon: number): string =>
  `<linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${horizon}">` +
  dusk.map((colour, i) => `<stop offset="${[0, 0.4, 0.65, 0.85, 1][i]}" stop-color="${colour}"/>`).join("") +
  `</linearGradient>`;

const glow = (x: number, y: number, r: number): string =>
  `<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${round(r * 2.4)}">` +
  `<stop offset=".35" stop-color="#ffb35c" stop-opacity=".7"/><stop offset=".6" stop-color="#ff8f5a" stop-opacity=".28"/>` +
  `<stop offset="1" stop-color="#f0755f" stop-opacity="0"/></radialGradient>`;

interface Icon {
  /** How large the masjid is. */
  scale: number;
  ground: number;
  /** Corner radius, for places that show the picture as it is instead of cutting their own shape. */
  corner: number;
}

function icon({ scale, ground, corner }: Icon): string {
  const middle = 256 + 4 * scale;
  const x = round(middle - 66 * scale), y = round(ground - 41 * scale), r = round(34 * scale);
  const hills = Math.round(ground - 14 * scale);
  // The sky stops just under the land, or its orange would show around the bottom corners.
  const under = ground + 16;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs>${sky(ground)}${glow(x, y, r)}<clipPath id="shape"><rect width="512" height="512" rx="${corner}"/></clipPath></defs>
<g clip-path="url(#shape)">
<path fill="url(#sky)" d="M0 0H512V${under}H0Z"/><path fill="url(#glow)" d="M0 0H512V${under}H0Z"/>
<circle fill="${SUN}" cx="${x}" cy="${y}" r="${r}"/>
<path fill="${HILLS}" d="M0 ${hills}C90 ${hills - 26} 170 ${hills + 14} 270 ${hills + 4}S430 ${hills - 32} 512 ${hills - 10}V${under}H0Z"/>
<path fill="${LAND}" d="M0 ${ground + 8}Q256 ${ground - 20} 512 ${ground + 8}V512H0Z"/>
${masjid(middle, ground, scale)}
</g>
</svg>
`;
}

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

function share(font: string): string {
  const horizon = 560, scale = 1.72, middle = 872;
  const left = middle - MASJID_MIDDLE * scale;
  return `<!doctype html><style>
@font-face{font-family:Ysabeau;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:1 1000}
body{margin:0;font-family:Ysabeau;color:#fff}
svg{position:absolute;inset:0}
div{position:absolute;left:76px;top:62px}
h1{margin:0;font-size:132px;font-weight:300;line-height:1;letter-spacing:-.022em}
p{margin:20px 0 0 6px;font-size:50px;font-weight:500;line-height:1}
</style>
<svg viewBox="0 0 1200 630" width="1200" height="630">
<defs>${sky(horizon)}${glow(660, 470, 74)}</defs>
<path fill="url(#sky)" d="M0 0H1200V630H0Z"/><path fill="url(#glow)" d="M0 0H1200V630H0Z"/>
<circle fill="${SUN}" cx="660" cy="470" r="74"/>
<path fill="${HILLS}" d="M0 508C160 462 330 486 520 506S880 454 1010 470s140 20 190 8V630H0Z"/>
<path fill="${LAND}" d="M0 ${horizon - 1}H1200V630H0Z"/>
<g transform="translate(${left} ${horizon - 160 * scale}) scale(${scale})">${houses(430, [78, 84, 72, 90, 76])}${houses(1056, [80, 74, 86])}</g>
${masjid(middle, horizon, scale)}
</svg>
<div><h1>Masjid Uwais</h1><p>Prayer times</p></div>`;
}

await mkdir(new URL("icons/", PUBLIC), { recursive: true });

const plain = icon({ scale: 2.2, ground: 430, corner: 112 });
await writeFile(new URL("favicon.svg", PUBLIC), plain);

const browser = await chromium.launch();

async function picture(name: string, html: string, width: number, height: number, transparent = false): Promise<void> {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html);
  await page.evaluate("document.fonts.ready.then(() => null)");
  await page.screenshot({ path: new URL(`icons/${name}`, PUBLIC).pathname, omitBackground: transparent });
  await page.close();
}
const alone = (svg: string): string => `<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`;

await picture("icon-192.png", alone(plain), 192, 192, true);
await picture("icon-512.png", alone(plain), 512, 512, true);
// Android may cut this one to a circle, so the masjid stays inside the middle four fifths.
await picture("maskable-512.png", alone(icon({ scale: 1.8, ground: 394, corner: 0 })), 512, 512);
await picture("apple-touch-icon.png", alone(icon({ scale: 2.1, ground: 424, corner: 0 })), 180, 180);
await picture("share.png", share((await readFile(FONT)).toString("base64")), 1200, 630);

await browser.close();
