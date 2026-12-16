import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseLight, LIGHTS, plateLuma } from "../src/pipeline/light.ts";
import type { LightSample } from "../src/pipeline/light.ts";

const loft: LightSample = {
  subjectLuma: 0.28,
  surroundLuma: 0.2,
  personLab: [62, 6, 8],
  plateLinear: [0.42, 0.43, 0.48],
  plateLab: [68, 1, 2],
};

test("a backlit subject stays on the day grade and is lifted", () => {
  const pick = chooseLight(
    {
      subjectLuma: 0.07,
      surroundLuma: 0.42,
      personLab: [28, 12, 18],
      plateLinear: [0.5, 0.52, 0.58],
      plateLab: [72, 0, -2],
    },
    "auto",
  );
  assert.equal(pick.backlit, true);
  assert.equal(pick.id, "day");
  assert.ok(pick.exposure >= 1.25 && pick.exposure <= 2.1, `exposure ${pick.exposure}`);
  assert.ok(pick.keyLift > 0.1);
  assert.ok(pick.colorStrength <= 0.5, `strength ${pick.colorStrength}`);
  assert.ok(pick.meanClamp[2] <= 10, `b clamp ${pick.meanClamp[2]}`);
});

test("auto does not hide a bright subject in the evening grade", () => {
  const pick = chooseLight(loft, "auto");
  assert.equal(pick.backlit, false);
  assert.notEqual(pick.id, "evening");
  assert.equal(pick.exposure, 1);
});

test("a manual evening choice is kept", () => {
  const pick = chooseLight(
    {
      subjectLuma: 0.08,
      surroundLuma: 0.4,
      personLab: [30, 10, 16],
      plateLinear: [0.5, 0.52, 0.58],
      plateLab: [72, 0, -2],
    },
    "evening",
  );
  assert.equal(pick.id, "evening");
  assert.equal(pick.backlit, true);
  assert.ok(pick.grade[2] < pick.grade[0]);
});

test("warm and evening grades stay subtle", () => {
  assert.ok(LIGHTS.warm.grade[0] < 1.08 && LIGHTS.warm.grade[2] > 0.88);
  assert.ok(LIGHTS.evening.grade[0] > 0.75 && LIGHTS.evening.grade[2] > 0.6);
  assert.ok(LIGHTS.evening.grade[2] < LIGHTS.evening.grade[0]);
  const warm = chooseLight(loft, "warm");
  const evening = chooseLight(loft, "evening");
  assert.ok(warm.colorStrength <= 0.5 && evening.colorStrength <= 0.5);
});

test("plate luma is the Rec.709 mix", () => {
  assert.ok(Math.abs(plateLuma([1, 1, 1]) - 1) < 1e-6);
});
