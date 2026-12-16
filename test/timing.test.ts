import assert from "node:assert/strict";
import { test } from "node:test";
import { mediaStepSeconds, segmentEveryFor } from "../src/pipeline/timing.ts";

test("file and offline blends step on media time, not a stalled or rushed wall clock", () => {
  const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} vs ${expected}`);
  near(mediaStepSeconds(null, 0, 10), 1 / 30);
  near(mediaStepSeconds(1, 1 + 1 / 30, 10), 1 / 30);
  near(mediaStepSeconds(1, 1.5, 10), 0.5);
  near(mediaStepSeconds(9.75, 0, 10), 0.25);
  assert.equal(mediaStepSeconds(2, 2, 10), 0);
  assert.equal(mediaStepSeconds(0, 4, 10), 0.5);
});

test("offline mode segments every frame", () => {
  assert.equal(segmentEveryFor(true, 3), 1);
  assert.equal(segmentEveryFor(false, 3), 3);
  assert.equal(segmentEveryFor(false, 1), 1);
});
