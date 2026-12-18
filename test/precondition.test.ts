import assert from "node:assert/strict";
import { test } from "node:test";
import { applyConfidentCore, confidentCoreAlpha, crushGhostAlpha } from "../src/pipeline/mask.ts";
import { applyLiftLut, buildLiftLut, meanSrgbLuma, needsLumaLift } from "../src/pipeline/precondition.ts";

test("dim frames lift and bright frames do not", () => {
  const dark = new Uint8ClampedArray([20, 18, 16, 255, 30, 28, 24, 255]);
  const bright = new Uint8ClampedArray([210, 208, 200, 255]);
  assert.equal(needsLumaLift(meanSrgbLuma(dark)), true);
  assert.equal(needsLumaLift(meanSrgbLuma(bright)), false);
  assert.ok(meanSrgbLuma(dark) < 0.28);
  const lut = buildLiftLut();
  assert.equal(lut[0], 0);
  assert.equal(lut[255], 255);
  const lifted = new Uint8ClampedArray(dark);
  applyLiftLut(lifted, lut);
  assert.ok(lifted[0]! > dark[0]!, `shadow ${dark[0]} lifted to ${lifted[0]}`);
  assert.equal(lifted[3], 255);
});

test("the confident-core curve crushes ghosts and keeps a soft step", () => {
  assert.equal(confidentCoreAlpha(0.2), 0);
  assert.equal(confidentCoreAlpha(0.55), 1);
  assert.equal(confidentCoreAlpha(0.9), 1);
  const mid = confidentCoreAlpha(0.45);
  assert.ok(Math.abs(mid - 0.5) < 1e-6, `smoothstep at 0.45 is ${mid}`);
  const mask = new Float32Array([0.1, 0.45, 0.7]);
  crushGhostAlpha(mask);
  assert.equal(mask[0], 0);
  assert.ok(mask[1]! > 0.4);
  applyConfidentCore(mask);
  assert.equal(mask[0], 0);
  assert.equal(mask[2], 1);
  assert.ok(mask[1]! > 0.4 && mask[1]! < 0.7);
});
