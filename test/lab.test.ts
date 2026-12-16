import assert from "node:assert/strict";
import { test } from "node:test";
import { labStats, labTransfer, rgb8ToLab } from "../src/pipeline/lab.ts";

test("white maps near Lab 100, 0, 0", () => {
  const [l, a, b] = rgb8ToLab(255, 255, 255);
  assert.ok(Math.abs(l - 100) < 0.5, `L ${l}`);
  assert.ok(Math.abs(a) < 0.5, `a ${a}`);
  assert.ok(Math.abs(b) < 0.5, `b ${b}`);
});

test("transfer moves the mean partway and clamps a wild plate", () => {
  const src = labStats(Array.from({ length: 12 }, () => [50, 10, 18] as [number, number, number]));
  const dst = labStats(Array.from({ length: 12 }, () => [80, 40, -30] as [number, number, number]));
  assert.ok(src && dst);
  const transfer = labTransfer(src, dst);
  const moved = 10 * transfer.scale[1] + transfer.shift[1];
  assert.ok(moved > 10 && moved <= 18.5, `a moved to ${moved}`);
  const movedL = 50 * transfer.scale[0] + transfer.shift[0];
  assert.ok(movedL > 50 && movedL <= 68.5, `L moved to ${movedL}`);
});
