import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  bleedEdge,
  decontaminateEdge,
  edgeBandMask,
  haloFlag,
  lumaOf,
  measureEdgeBand,
  premultiply,
  rimAmount,
  satOf,
  wrapAmount,
  type Rgb,
} from "../src/pipeline/edge.ts";

const HAIR: Rgb = [0.12, 0.08, 0.06];
const ORANGE: Rgb = [0.72, 0.22, 0.08];
const COOL: Rgb = [0.5, 0.55, 0.65];
const FRINGE: Rgb = [0.92, 0.93, 0.95];
const GREY: Rgb = [0.75, 0.76, 0.78];

test("wrap and rim scale with the plate behind the edge and stay capped", () => {
  assert.ok(wrapAmount(0.05, 0.34) < wrapAmount(0.9, 0.34));
  assert.ok(wrapAmount(0.9, 0.34) <= 0.08);
  assert.ok(wrapAmount(0.05, 0.34) < 0.01);
  assert.equal(rimAmount(0.3, 0.8, 0.22), 0);
  assert.ok(rimAmount(0.7, 0.2, 0.22) > 0);
  assert.ok(rimAmount(0.7, 0.2, 0.22) <= 0.05 * 0.55 * 0.25 + 1e-6);
});

test("an orange rim and a light fringe in the edge band are removed", () => {
  const width = 36;
  const height = 36;
  const alpha = new Float32Array(width * height);
  const rgb = new Float64Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = x >= 10 && x < 26 && y >= 8 && y < 28;
      alpha[y * width + x] = inside ? 1 : 0;
    }
  }
  const mask = edgeBandMask(alpha, width, height, 3);
  let edgeCount = 0;
  let interiorCount = 0;
  for (let i = 0; i < mask.length; i++) {
    const kind = mask[i] ?? 0;
    const color = kind === 1 ? ORANGE : HAIR;
    rgb[i * 3] = color[0];
    rgb[i * 3 + 1] = color[1];
    rgb[i * 3 + 2] = color[2];
    if (kind === 1) edgeCount++;
    if (kind === 2) interiorCount++;
  }
  assert.ok(edgeCount > 20 && interiorCount > 20, `edge ${edgeCount} interior ${interiorCount}`);
  const before = measureEdgeBand(rgb, alpha, width, height, 3);
  assert.equal(haloFlag(before), true, `orange band luma ${before.luma} sat ${before.sat}`);

  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 1) continue;
    const cleaned = decontaminateEdge(ORANGE, HAIR, COOL, 0.06, 0.4);
    rgb[i * 3] = cleaned[0];
    rgb[i * 3 + 1] = cleaned[1];
    rgb[i * 3 + 2] = cleaned[2];
    assert.ok(lumaOf(cleaned) >= lumaOf(ORANGE) * 0.9, "a feather pixel is not pulled dark");
    assert.ok(satOf(cleaned) < satOf(ORANGE) * 0.35);
    assert.ok(cleaned[2] - cleaned[0] < 0.05, "plate blue is not painted onto the hair");
  }
  const after = measureEdgeBand(rgb, alpha, width, height, 3);
  assert.ok(after.sat < 0.05, `cleaned sat halo ${after.sat}`);
  assert.equal(haloFlag({ luma: 0, sat: after.sat }), false);

  for (let i = 0; i < mask.length; i++) {
    if ((mask[i] ?? 0) === 0) continue;
    const color = HAIR;
    rgb[i * 3] = color[0];
    rgb[i * 3 + 1] = color[1];
    rgb[i * 3 + 2] = color[2];
  }
  const quiet = measureEdgeBand(rgb, alpha, width, height, 3);
  assert.equal(haloFlag(quiet), false);

  const light = decontaminateEdge(FRINGE, HAIR, GREY, 0.06, 0.35);
  assert.ok(lumaOf(light) > lumaOf(HAIR) * 2);
  const pixel = premultiply(light, GREY, 0.35);
  const crushed = premultiply(HAIR, GREY, 0.35);
  assert.ok(lumaOf(pixel) > lumaOf(crushed) + 0.05, "partial alpha does not composite as a dark contour");
});

test("the compositor uses the same wrap cap and edge replacement", () => {
  const shader = readFileSync("src/pipeline/shaders.ts", "utf8");
  assert.match(shader, /vec3 decontaminateEdge\(vec3 edge, vec3 interior, vec3 plate, float wrapStrength, float alpha\)/);
  assert.match(shader, /alpha < 0\.72 \|\| edgeY <= cap/);
  assert.match(shader, /mix\(a, smoothstep\(0\.02, 0\.65, a\), 0\.65\)/);
  assert.match(shader, /min\(max\(u_rimStrength, 0\.0\), 0\.05\)/);
  assert.match(shader, /vec3 bleedInterior\(vec2 uv, vec2 suv, vec3 edge, float alpha\)/);
  assert.match(shader, /alpha <= 0\.05 \|\| alpha >= 0\.92/);
  assert.match(shader, /if \(a < 0\.30\) return 0\.0;/);
  assert.match(shader, /if \(a >= 0\.55\) return 1\.0;/);
});

test("a bright fringe copies the nearest opaque interior and does not halo", () => {
  const edge: Rgb = [0.96, 0.97, 0.98];
  const hair: Rgb = [0.1, 0.08, 0.07];
  const plate: Rgb = [0.9, 0.91, 0.88];
  const far: Rgb = [0.4, 0.4, 0.4];
  const bled = bleedEdge(edge, 0.4, [
    { rgb: edge, alpha: 0.2, dist: 2 },
    { rgb: hair, alpha: 0.96, dist: 2 },
    { rgb: far, alpha: 0.99, dist: 4 },
  ]);
  assert.ok(Math.abs(lumaOf(bled) - lumaOf(hair)) < 0.03, `bled luma ${lumaOf(bled)}`);
  const halo = premultiply(edge, plate, 0.4);
  const pixel = premultiply(bled, plate, 0.4);
  assert.ok(lumaOf(halo) > lumaOf(pixel) + 0.05, "the white wall is no longer in the fringe");
  assert.ok(lumaOf(pixel) > lumaOf(hair) + 0.25, "partial alpha stays a blend, not a black line");
  assert.deepEqual(bleedEdge(edge, 0.96, [{ rgb: hair, alpha: 1, dist: 2 }]), edge);
  assert.deepEqual(bleedEdge(edge, 0.4, [{ rgb: hair, alpha: 0.99, dist: 6 }]), edge);
});
