import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin, type Rolldown } from "vite";

const SOURCE = fileURLToPath(new URL("src/sw/sw.ts", import.meta.url));

/** The pages that work offline. The admin page and everything only it uses are left out. */
const PAGES = ["index.html", "timetable.html", "ramadan.html", "tv.html"];

/** Today shows it, and it is the icon on every page’s tab. It isn’t a built file, so nothing in the pages’ code names it. */
const LOGO = "/logo.svg";

/** Compiles the service worker into /sw.js, with the list of files it stores in advance. Builds only: there is none in dev. */
export function serviceWorker(): Plugin {
  return {
    name: "uwais:service-worker",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle: {
      // Last, when the pages and the files they name are final.
      order: "post",
      async handler(_options, bundle) {
        const files = [LOGO, ...filesOf(bundle).map((file) => `/${file}`)];
        const { define, build: { target } } = this.environment.config;
        const source = await compile({ ...define, __FILES__: JSON.stringify(files) }, target);
        this.emitFile({ type: "asset", fileName: "sw.js", source });
      },
    },
  };
}

/** Every built file that the offline pages need, found by following file names from the pages through the styles and scripts. */
function filesOf(bundle: Rolldown.OutputBundle): string[] {
  const assets = Object.keys(bundle).filter((file) => file.startsWith("assets/") && !isForeignFont(file));
  const needed = new Set(PAGES);
  // A Set also visits what is added to it on the way.
  for (const file of needed) {
    const output = bundle[file];
    if (!output) throw new Error(`The service worker needs ${file}, which this build doesn’t have`);
    const text = output.type === "chunk" ? output.code : output.source;
    if (typeof text !== "string") continue;
    for (const asset of assets) if (text.includes(basename(asset))) needed.add(asset);
  }
  return [...needed].slice(PAGES.length);
}

/** The site is in English, so the other alphabets are only fetched if a notice ever uses one. */
const isForeignFont = (file: string): boolean => file.endsWith(".woff2") && !/-latin-(?!ext)/.test(file);

async function compile(define: Record<string, string>, target: string | string[] | false): Promise<string> {
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    define,
    build: { write: false, target, rolldownOptions: { input: SOURCE, output: { format: "iife" } } },
  }) as Rolldown.RolldownOutput;
  return result.output[0].code;
}
