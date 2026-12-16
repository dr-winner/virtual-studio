import assert from "node:assert/strict";
import { test } from "node:test";
import { defocusFor } from "../src/pipeline/analyze.ts";
import { LOOK } from "../src/pipeline/features.ts";

test("background softness and edge wrap stay faint", () => {
  assert.ok(defocusFor(0.01, 0.02) < 0.2);
  assert.ok(defocusFor(0.005, 0.08) <= 0.26);
  assert.ok(LOOK.wrapStrength > 0 && LOOK.wrapStrength <= 0.08);
  assert.ok(LOOK.rimStrength > 0 && LOOK.rimStrength <= 0.08);
});
