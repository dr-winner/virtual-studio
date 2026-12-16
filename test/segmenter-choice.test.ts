import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldFallBack } from "../src/pipeline/segmenter.ts";

test("auto falls back only after a slow median", () => {
  assert.equal(shouldFallBack([80, 80, 80, 80, 80]), false);
  assert.equal(shouldFallBack([10, 12, 11, 13, 12, 14]), false);
  assert.equal(shouldFallBack([70, 80, 90, 75, 88, 92]), true);
});
