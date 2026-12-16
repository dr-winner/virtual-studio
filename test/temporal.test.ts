import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { temporalAlpha } from "../src/pipeline/temporal.ts";

test("a stale foreground pixel is dropped when the current matte is background", () => {
  assert.equal(temporalAlpha(0.02, 0.92, 1 / 30, 0.14, true, false), 0.02);
  const held = temporalAlpha(0.55, 0.58, 1 / 30, 0.14, true, false);
  assert.ok(held > 0.5 && held < 0.6, `feather ${held}`);
  const shader = readFileSync("src/pipeline/shaders.ts", "utf8");
  assert.match(shader, /curr < 0\.18 && prev > curr \+ 0\.2/);
});
