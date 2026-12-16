import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewSilhouette, silhouetteOf } from "../src/pipeline/silhouette.ts";

function solid(width: number, height: number, coverage: number): Float32Array {
  const mask = new Float32Array(width * height);
  const cols = Math.round(width * coverage);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < cols; x++) mask[y * width + x] = 1;
  }
  return mask;
}

test("a small shift is kept and a blown-out silhouette is held", () => {
  const first = silhouetteOf(solid(80, 80, 0.4), 80, 80);
  const close = silhouetteOf(solid(80, 80, 0.42), 80, 80);
  const kept = reviewSilhouette(first, close, []);
  assert.equal(kept.accept, true);

  const grew = silhouetteOf(solid(80, 80, 0.62), 80, 80);
  const tighter = reviewSilhouette(first, grew, []);
  assert.equal(tighter.accept, false);

  const blob = silhouetteOf(solid(80, 80, 0.9), 80, 80);
  const held = reviewSilhouette(first, blob, []);
  assert.equal(held.accept, false);
  assert.equal(held.streak.length, 1);
});

test("three agreeing frames replace a frozen silhouette", () => {
  const first = silhouetteOf(solid(80, 80, 0.3), 80, 80);
  const moved = silhouetteOf(solid(80, 80, 0.7), 80, 80);
  const one = reviewSilhouette(first, moved, []);
  const two = reviewSilhouette(first, moved, one.streak);
  const three = reviewSilhouette(first, moved, two.streak);
  assert.equal(one.accept, false);
  assert.equal(two.accept, false);
  assert.equal(three.accept, true);
  assert.equal(three.streak.length, 0);
});
