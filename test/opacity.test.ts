import assert from "node:assert/strict";
import { test } from "node:test";
import { interiorHolds, interiorMean } from "../src/pipeline/opacity.ts";

function mask(width: number, height: number, fill: (x: number, y: number) => number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[y * width + x] = fill(x, y);
  }
  return out;
}

test("a solid person with a soft edge stays at 1 in the interior", () => {
  const m = mask(80, 80, (x, y) => {
    const inside = x > 8 && x < 72 && y > 8 && y < 72;
    const edge = x > 4 && x < 76 && y > 4 && y < 76;
    if (inside) return 1;
    if (edge) return 0.35;
    return 0;
  });
  const mean = interiorMean(m, 80, 80);
  assert.ok(mean !== null && mean >= 0.97, `interior ${mean}`);
  assert.equal(interiorHolds(m, 80, 80), true);
});

test("a half-alpha torso does not count as opaque", () => {
  const m = mask(80, 80, (x, y) => (x > 10 && x < 70 && y > 10 && y < 70 ? 0.55 : 0));
  assert.equal(interiorMean(m, 80, 80), null);
  assert.equal(interiorHolds(m, 80, 80), false);
});

test("an empty frame has no interior", () => {
  assert.equal(interiorMean(new Float32Array(40 * 40), 40, 40), null);
});
