import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deskBand,
  deskPlaneX,
  FRAME_PRESETS,
  hasVerticalSeam,
  horizonY,
  screenXOnRay,
} from "../src/pipeline/framing.ts";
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

test("a flat shade has no seam and a pasted band does", () => {
  const flat = Array.from({ length: 32 }, () => 0.4);
  assert.equal(hasVerticalSeam(flat), false);
  const seam = flat.slice();
  for (let i = 12; i < 20; i++) seam[i] = 0.62;
  assert.equal(hasVerticalSeam(seam), true);
});
