import { expect, test } from "vitest";
import { corners } from "../../src/client/clouds.ts";

/* Where two cells of the clouds' grid disagree about a corner they share, a straight edge shows in the sky. */
test("neighbouring cells of the clouds share their corners, also where the grid repeats", () => {
  const cells = corners(), size = Math.sqrt(cells.length / 4);
  /** The four corners of a cell: left and right above, left and right below. */
  const cell = (x: number, y: number): number[] => {
    const at = ((y % size) * size + (x % size)) * 4;
    return [...cells.subarray(at, at + 4)];
  };
  let apart = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [, right, below, across] = cell(x, y), beside = cell(x + 1, y), under = cell(x, y + 1);
      if (beside[0] !== right || beside[2] !== across || under[0] !== below || under[1] !== across) apart++;
    }
  }
  expect(apart).toBe(0);
  // And there is something in them to make clouds of.
  expect(new Set(cells).size).toBe(256);
});
