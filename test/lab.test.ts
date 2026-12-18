import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyLab,
  labStats,
  labTransfer,
  rgb8ToLab,
  SKIN_CHROMA_MIN_RATIO,
  SKIN_HUE_MAX_DRIFT,
  skinDrift,
  type Lab,
} from "../src/pipeline/lab.ts";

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

test("a blue plate is flagged when it pulls skin hue or chroma too far", () => {
  const skin: Lab = [58, 14, 18];
  const src = labStats(Array.from({ length: 12 }, () => skin));
  const dst = labStats(Array.from({ length: 12 }, () => [62, 2, -28] as Lab));
  assert.ok(src && dst);
  const transfer = labTransfer(src, dst, [12, 10, 40]);
  const raw: Lab = [
    skin[0] * transfer.scale[0] + transfer.shift[0],
    skin[1] * transfer.scale[1] + transfer.shift[1],
    skin[2] * transfer.scale[2] + transfer.shift[2],
  ];
  const rawDrift = skinDrift(skin, raw);
  const flagged =
    rawDrift.chromaRatio < SKIN_CHROMA_MIN_RATIO ||
    Math.abs(rawDrift.hueDrift) > SKIN_HUE_MAX_DRIFT ||
    raw[2] < 4;
  assert.equal(flagged, true, `raw chroma ${rawDrift.chromaRatio} hue ${rawDrift.hueDrift} b ${raw[2]}`);
  const guarded = applyLab(skin, transfer, 0.9);
  const drift = skinDrift(skin, guarded);
  assert.ok(drift.chromaRatio >= SKIN_CHROMA_MIN_RATIO - 0.02, `chroma ${drift.chromaRatio}`);
  assert.ok(Math.abs(drift.hueDrift) <= SKIN_HUE_MAX_DRIFT + 0.02, `hue ${drift.hueDrift}`);
  assert.ok(guarded[2] > 4, `b ${guarded[2]}`);
  assert.ok(Math.abs(guarded[0] - skin[0]) <= 10, `L ${guarded[0]}`);
});

test("dim skin does not take a cool blue shift", () => {
  const skin: Lab = [18, 12, 16];
  const src = labStats(Array.from({ length: 12 }, () => skin));
  const dst = labStats(Array.from({ length: 12 }, () => [24, 4, -20] as Lab));
  assert.ok(src && dst);
  const transfer = labTransfer(src, dst, [12, 12, 40]);
  const strength = 0.45;
  const raw: Lab = [
    skin[0] * transfer.scale[0] + transfer.shift[0],
    skin[1] * transfer.scale[1] + transfer.shift[1],
    skin[2] * transfer.scale[2] + transfer.shift[2],
  ];
  const mixedB = skin[2] + (raw[2] - skin[2]) * strength;
  const guarded = applyLab(skin, transfer, 0.9);
  assert.ok(mixedB < skin[2] - 2, `the unguarded plate is cool, b ${mixedB}`);
  assert.ok(guarded[2] > mixedB + 2, `dim b ${guarded[2]} vs mixed ${mixedB}`);
  assert.ok(guarded[2] > 8, `dim face b ${guarded[2]}`);
});
