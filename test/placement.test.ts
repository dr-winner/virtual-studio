import assert from "node:assert/strict";
import { test } from "node:test";
import { boundsOf, keepLargestComponent, shouldInvertMask } from "../src/pipeline/mask.ts";
import { IDENTITY_PLACEMENT, placementFor } from "../src/pipeline/placement.ts";

test("bounds and invert follow a centered person", () => {
  const w = 20;
  const h = 20;
  const mask = new Float32Array(w * h);
  for (let y = 4; y < 16; y++) {
    for (let x = 6; x < 14; x++) mask[y * w + x] = 0.9;
  }
  const bounds = boundsOf(mask, w, h);
  assert.ok(bounds);
  assert.ok(bounds.x > 0.2 && bounds.x < 0.4);
  assert.equal(shouldInvertMask(mask, w, h), false);
  const inverted = Float32Array.from(mask, (v) => 1 - v);
  assert.equal(shouldInvertMask(inverted, w, h), true);
});

test("a disconnected blob is removed and the soft edge of the person stays", () => {
  const w = 32;
  const h = 32;
  const mask = new Float32Array(w * h);
  for (let y = 8; y < 24; y++) {
    for (let x = 10; x < 22; x++) mask[y * w + x] = 0.9;
  }
  mask[12 * w + 9] = 0.12;
  mask[2 * w + 2] = 0.95;
  mask[2 * w + 3] = 0.95;
  mask[3 * w + 2] = 0.8;
  keepLargestComponent(mask, w, h);
  assert.equal(mask[2 * w + 2], 0);
  assert.equal(mask[2 * w + 3], 0);
  assert.ok(mask[14 * w + 16]! > 0.8);
  assert.ok(mask[12 * w + 9]! > 0.1);
});

test("camera match off is identity, on scales to the target height", () => {
  const bounds = { x: 0.2, y: 0.1, width: 0.4, height: 0.5 };
  const off = placementFor(bounds, { targetHeight: 0.9, targetBottom: 1, perspective: 0.04 }, false);
  assert.deepEqual(off, IDENTITY_PLACEMENT);
  const on = placementFor(bounds, { targetHeight: 0.9, targetBottom: 1, perspective: 0.04 }, true);
  assert.equal(on.scale, 1.8);
  assert.equal(on.anchorX, 0.4);
  assert.equal(on.anchorY, 0.6);
  assert.equal(on.targetY, 1);
});
