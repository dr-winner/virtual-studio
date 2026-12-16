import assert from "node:assert/strict";
import { test } from "node:test";
import { initialQuality, qualitySettings, stepQuality } from "../src/pipeline/quality.ts";

test("slow frames step quality down, fast frames step it up, with a hold", () => {
  const start = initialQuality(0);
  assert.equal(start.level, 2);
  assert.equal(qualitySettings(2).targetFps, 30);
  assert.equal(qualitySettings(0).targetFps, 24);
  assert.equal(qualitySettings(0).segmentEvery, 3);
  const slow = Array.from({ length: 12 }, () => 50);
  const down = stepQuality(start, slow, 2000);
  assert.equal(down.level, 1);
  const held = stepQuality(down, slow, 2500);
  assert.equal(held.level, 1);
  const fast = Array.from({ length: 12 }, () => 16);
  const up = stepQuality(down, fast, 4000);
  assert.equal(up.level, 2);
});
