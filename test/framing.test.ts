import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contactShade,
  deskBand,
  deskKeyLight,
  deskPlaneX,
  deskShade,
  FRAME_PRESETS,
  hasVerticalSeam,
  horizonY,
  screenXOnRay,
} from "../src/pipeline/framing.ts";
import { seatBehindDesk, screenY } from "../src/pipeline/placement.ts";
import { SETS } from "../src/pipeline/sets.ts";

test("the medium desk sits in the bottom of the frame, under the horizon", () => {
  const medium = FRAME_PRESETS.medium;
  const band = 1 - medium.deskFar;
  assert.ok(band >= 0.1 && band <= 0.18, `band ${band}`);
  for (const set of SETS) {
    const horizon = horizonY(set.pitchDeg, set.fovDeg);
    assert.ok(horizon < 0.5, `${set.id} horizon ${horizon} should sit above center`);
    assert.ok(set.deskEdge > horizon + 0.2, `${set.id} desk is not in front of the camera`);
    const band = deskBand(set.deskEdge);
    assert.ok(band.near > band.far && band.face > band.near);
    assert.ok(band.face - band.far < 0.2, `${set.id} desk is too tall`);
  }
});

test("desk-space x lies on a ray through the plate horizon", () => {
  const horizon = horizonY(-11, 64);
  const far = FRAME_PRESETS.medium.deskFar;
  const near = deskBand(far).near;
  const world = deskPlaneX(0.62, far, horizon);
  const atNear = screenXOnRay(world, near, horizon);
  assert.ok(Math.abs(deskPlaneX(atNear, near, horizon) - world) < 1e-6);
  const atMid = screenXOnRay(world, (far + near) / 2, horizon);
  assert.ok(atNear > 0.62, "the ray opens toward the camera");
  assert.ok(atMid > 0.62 && atMid < atNear);
});

test("close, medium, and wide keep a webcam head, shoulders, and a hidden crop", () => {
  const cue = { eyeX: 0.5, eyeY: 0.35, head: 0.2 };
  const bounds = { x: 0.2, y: 0.08, width: 0.6, height: 0.88 };
  for (const spec of Object.values(FRAME_PRESETS)) {
    assert.ok(spec.head >= 0.22 && spec.head <= 0.3, spec.id);
    assert.ok(spec.shoulders >= 0.45 && spec.shoulders <= 0.6, spec.id);
    const band = 1 - spec.deskFar;
    assert.ok(band >= 0.1 - 1e-6 && band <= 0.18 + 1e-6, `${spec.id} band ${band}`);
    const placed = seatBehindDesk(cue, bounds, SETS[0]!, true, spec, 0.4);
    const head = cue.head * placed.scale;
    const shoulders = 0.4 * placed.scale;
    assert.ok(head >= 0.2 && head <= 0.34, `${spec.id} head ${head}`);
    assert.ok(shoulders >= 0.44 && shoulders <= 0.64, `${spec.id} shoulders ${shoulders}`);
    const bottom = screenY(bounds.y + bounds.height, placed.anchorY, placed.scale, placed.targetY);
    assert.ok(bottom >= spec.deskFar, `${spec.id} crop ${bottom}`);
  }
});

test("the procedural desk shade has no vertical seam", () => {
  const horizon = horizonY(-11, 64);
  const far = FRAME_PRESETS.medium.deskFar;
  const near = deskBand(far).near;
  const y = (far + near) / 2;
  const columns = Array.from({ length: 64 }, (_, i) => deskShade((i + 0.5) / 64, y, horizon, far, near));
  assert.equal(hasVerticalSeam(columns), false);
});

test("the desk key light is continuous across the frame", () => {
  const columns = Array.from({ length: 64 }, (_, i) => deskKeyLight((i + 0.5) / 64, 0.62, -0.48));
  assert.equal(hasVerticalSeam(columns), false);
  for (let i = 1; i < columns.length; i++) {
    assert.ok(Math.abs((columns[i] ?? 0) - (columns[i - 1] ?? 0)) < 0.03, `step ${i}`);
  }
});

test("a feathered contact shadow is not a rectangle", () => {
  const hard = Array.from({ length: 64 }, (_, i) => (i >= 18 && i < 46 ? 1 : 0));
  assert.equal(hasVerticalSeam(hard, 4, 0.2), true);
  const sigma = 7;
  const radius = Math.ceil(sigma * 3);
  const blurred = hard.map((_, i) => {
    let acc = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const w = Math.exp(-(k * k) / (2 * sigma * sigma));
      acc += (hard[i + k] ?? 0) * w;
      weight += w;
    }
    return contactShade(acc / weight, 0.08);
  });
  assert.equal(hasVerticalSeam(blurred), false);
  assert.ok(contactShade(1, 0) <= 0.28 + 1e-6);
  assert.equal(contactShade(0.05, 0), 0);
  const ramp = Array.from({ length: 24 }, (_, i) => contactShade(i / 23, 0.15));
  assert.equal(hasVerticalSeam(ramp), false);
});

test("a flat shade has no seam and a pasted band does", () => {
  const flat = Array.from({ length: 32 }, () => 0.4);
  assert.equal(hasVerticalSeam(flat), false);
  const seam = flat.slice();
  for (let i = 12; i < 20; i++) seam[i] = 0.62;
  assert.equal(hasVerticalSeam(seam), true);
});
