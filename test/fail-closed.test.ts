import assert from "node:assert/strict";
import { test } from "node:test";
import {
  displayFor,
  DROP_LIMIT,
  FREEZE_BEFORE_STOP_MS,
  initialFailState,
  noteDrop,
  noteFailure,
  noteGood,
  noteStart,
  noteUserStop,
} from "../src/pipeline/fail-closed.ts";

test("display never selects the camera", () => {
  for (const mode of ["idle", "starting", "live", "frozen", "off"] as const) {
    const display = displayFor(mode);
    assert.notEqual(display, "camera");
    assert.ok(display === "plate" || display === "hold" || display === "composite");
  }
  assert.equal(displayFor("starting"), "plate");
  assert.equal(displayFor("live"), "composite");
  assert.equal(displayFor("frozen"), "hold");
  assert.equal(displayFor("off"), "plate");
});

test("drops before a good frame turn the camera off onto the plate", () => {
  let state = noteStart(initialFailState());
  for (let i = 0; i < DROP_LIMIT - 1; i++) state = noteDrop(state, 1000 + i);
  assert.equal(state.mode, "starting");
  state = noteDrop(state, 2000);
  assert.equal(state.mode, "off");
  assert.equal(displayFor(state.mode), "plate");
});

test("drops after a good frame hold, then turn the camera off", () => {
  let state = noteGood(noteStart(initialFailState()));
  for (let i = 0; i < DROP_LIMIT - 1; i++) state = noteDrop(state, 1000);
  assert.equal(state.mode, "live");
  state = noteDrop(state, 5000);
  assert.equal(state.mode, "frozen");
  assert.equal(displayFor(state.mode), "hold");
  state = noteDrop(state, 5000 + FREEZE_BEFORE_STOP_MS);
  assert.equal(state.mode, "off");
});

test("a good frame while frozen returns to live", () => {
  let state = noteGood(noteStart(initialFailState()));
  for (let i = 0; i < DROP_LIMIT; i++) state = noteDrop(state, 1000);
  assert.equal(state.mode, "frozen");
  state = noteGood(state);
  assert.equal(state.mode, "live");
  assert.equal(state.consecutiveDrops, 0);
});

test("failure and user stop do not revive from later drops", () => {
  const failed = noteFailure(noteGood(initialFailState()));
  assert.equal(noteDrop(failed, 99999).mode, "off");
  const stopped = noteUserStop();
  assert.equal(noteDrop(stopped, 99999).mode, "idle");
});
