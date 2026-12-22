import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";

test("the font has no HVAR table, which makes letters overlap on TVs from 2020", async () => {
  const file = await readFile(new URL("../../src/client/fonts/ysabeau-office-latin.woff2", import.meta.url));
  // A woff2 file starts with the list of its tables. The usual ones are numbers in it, and rarer ones like this are spelled out.
  const list = file.subarray(0, 512).toString("latin1");
  expect(list.startsWith("wOF2")).toBe(true);
  expect(list).toContain("STAT");
  expect(list).not.toContain("HVAR");
});
