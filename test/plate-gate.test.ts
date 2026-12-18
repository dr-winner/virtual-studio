import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlateGate, plateIsCurrent, requestPlate } from "../src/pipeline/plate-gate.ts";

test("frame 0 waits for the selected plate and ignores a late default", async () => {
  const gate = createPlateGate();
  let finishLoft: (() => void) | null = null;
  const loft = requestPlate(gate, "loft-window", () => new Promise((resolve) => {
    finishLoft = () => resolve();
  }));
  let cafeDone = false;
  const cafe = requestPlate(gate, "comfy-cafe", async () => {
    cafeDone = true;
  });
  let stepped = false;
  const ready = gate.pending.then(() => {
    stepped = true;
  });
  await Promise.resolve();
  assert.equal(stepped, false, "vs-step resolved before the selected plate decoded");
  assert.equal(cafeDone, true);
  finishLoft?.();
  await loft;
  await cafe;
  await ready;
  assert.equal(plateIsCurrent(gate, "comfy-cafe"), true);
  assert.equal(plateIsCurrent(gate, "loft-window"), false);
  assert.equal(gate.uploadedId, "comfy-cafe");
});
