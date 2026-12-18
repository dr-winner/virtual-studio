import assert from "node:assert/strict";
import { test } from "node:test";
import { boundsOf, fillSmallHoles, handsForward, keepCore, keepLargestComponent, portraitCue, shouldInvertMask, trimForegroundProp } from "../src/pipeline/mask.ts";
import { deskSampleY, IDENTITY_PLACEMENT, placementFor, screenY, seatBehindDesk, stepPlacement, type MatteHeightHold } from "../src/pipeline/placement.ts";
import { NO_DESK_FRAME } from "../src/pipeline/framing.ts";
import { SETS } from "../src/pipeline/sets.ts";

test("bounds and invert follow a centered person", () => {
  const w = 20;
  const h = 20;
  const mask = new Float32Array(w * h);
  for (let y = 4; y < 16; y++) {
    for (let x = 6; x < 14; x++) mask[y * w + x] = 0.9;
  }
  const bounds = boundsOf(mask, w, h);
  assert.ok(bounds);
  assert.ok(bounds.x > 0.2 && bounds.x < 0.4);
  assert.equal(shouldInvertMask(mask, w, h), false);
  const inverted = Float32Array.from(mask, (v) => 1 - v);
  assert.equal(shouldInvertMask(inverted, w, h), true);
});

test("a disconnected blob is removed and the soft edge of the person stays", () => {
  const w = 32;
  const h = 32;
  const mask = new Float32Array(w * h);
  for (let y = 8; y < 24; y++) {
    for (let x = 10; x < 22; x++) mask[y * w + x] = 0.9;
  }
  mask[12 * w + 9] = 0.12;
  mask[2 * w + 2] = 0.95;
  mask[2 * w + 3] = 0.95;
  mask[3 * w + 2] = 0.8;
  keepLargestComponent(mask, w, h);
  assert.equal(mask[2 * w + 2], 0);
  assert.equal(mask[2 * w + 3], 0);
  assert.ok(mask[14 * w + 16]! > 0.8);
  assert.ok(mask[12 * w + 9]! > 0.1);
});

const framing = { targetHeight: 0.9, targetBottom: 1, perspective: 0.04, targetEyeY: 0.4, targetHead: 0.36 };

test("a hole in the torso is filled and a bridged chair is dropped", () => {
  const w = 48;
  const h = 48;
  const mask = new Float32Array(w * h);
  for (let y = 8; y < 40; y++) {
    for (let x = 12; x < 36; x++) mask[y * w + x] = 0.95;
  }
  mask[20 * w + 22] = 0.05;
  mask[20 * w + 23] = 0.05;
  mask[21 * w + 22] = 0.05;
  fillSmallHoles(mask, w, h);
  assert.ok(mask[20 * w + 22]! > 0.7, `hole ${mask[20 * w + 22]}`);

  const bridged = new Float32Array(w * h);
  for (let y = 10; y < 36; y++) {
    for (let x = 8; x < 24; x++) bridged[y * w + x] = 0.95;
  }
  bridged[18 * w + 24] = 0.9;
  for (let y = 12; y < 22; y++) {
    for (let x = 26; x < 40; x++) bridged[y * w + x] = 0.9;
  }
  keepCore(bridged, w, h);
  assert.ok(bridged[20 * w + 16]! > 0.8);
  assert.equal(bridged[16 * w + 32], 0);

  const neck = new Float32Array(w * h);
  for (let y = 8; y < 40; y++) {
    for (let x = 6; x <= 20; x++) neck[y * w + x] = 0.95;
  }
  for (let y = 18; y <= 20; y++) {
    for (let x = 21; x <= 23; x++) neck[y * w + x] = 0.9;
  }
  for (let y = 10; y < 30; y++) {
    for (let x = 24; x < 42; x++) neck[y * w + x] = 0.9;
  }
  keepCore(neck, w, h);
  assert.ok(neck[24 * w + 12]! > 0.8, "the body stays");
  assert.equal(neck[18 * w + 32], 0, "a chair on a narrow neck is dropped");
});

test("camera match off is identity, on scales to the target height", () => {
  const bounds = { x: 0.2, y: 0.1, width: 0.4, height: 0.5 };
  const off = placementFor(null, bounds, framing, false);
  assert.deepEqual(off, IDENTITY_PLACEMENT);
  const on = placementFor(null, bounds, framing, true);
  assert.equal(on.scale, 1.8);
  assert.equal(on.anchorX, 0.4);
  assert.equal(on.anchorY, 0.6);
  assert.equal(on.targetY, 1);
});

test("eye line framing uses the head, not a wide desk in the matte", () => {
  const w = 40;
  const h = 40;
  const mask = new Float32Array(w * h);
  for (let y = 4; y < 16; y++) {
    for (let x = 16; x < 24; x++) mask[y * w + x] = 0.9;
  }
  for (let y = 28; y < 38; y++) {
    for (let x = 4; x < 36; x++) mask[y * w + x] = 0.9;
  }
  const cue = portraitCue(mask, w, h);
  assert.ok(cue);
  assert.ok(cue.head < 0.45, `head ${cue.head} should ignore the desk`);
  assert.ok(Math.abs(cue.eyeX - 0.5) < 0.08);
  const placed = placementFor(cue, { x: 0.1, y: 0.1, width: 0.8, height: 0.85 }, framing, true);
  assert.equal(placed.targetY, framing.targetEyeY);
  assert.ok(placed.scale < 2.2);
});

test("hands that hang below the elbows count as resting forward", () => {
  const w = 60;
  const h = 80;
  const mask = new Float32Array(w * h);
  for (let y = 10; y < 50; y++) {
    for (let x = 10; x < 50; x++) mask[y * w + x] = 1;
  }
  for (let y = 50; y < 72; y++) {
    for (let x = 24; x < 36; x++) mask[y * w + x] = 1;
  }
  assert.equal(handsForward(mask, w, h), true);
});

test("a narrow object under the arms is cut out of the matte", () => {
  const w = 80;
  const h = 120;
  const mask = new Float32Array(w * h);
  for (let y = 15; y < 90; y++) {
    for (let x = 18; x < 62; x++) mask[y * w + x] = 1;
  }
  for (let y = 96; y < 112; y++) {
    for (let x = 34; x < 46; x++) mask[y * w + x] = 1;
  }
  trimForegroundProp(mask, w, h);
  assert.equal(mask[40 * w + 40], 1);
  assert.equal(mask[100 * w + 40], 0);
});

const loft = SETS[0]!;

test("the desk edge hides the crop and the head stays a plausible size", () => {
  assert.ok(loft.deskEdge >= 0.82 && loft.deskEdge <= 0.9, `desk ${loft.deskEdge}`);
  assert.ok(1 - loft.deskEdge >= 0.1 && 1 - loft.deskEdge <= 0.18);
  assert.ok(loft.targetHead >= 0.22 && loft.targetHead <= 0.3);
  const cue = { eyeX: 0.48, eyeY: 0.33, head: 0.42 };
  const bounds = { x: 0.2, y: 0.08, width: 0.55, height: 0.9 };
  const placed = seatBehindDesk(cue, bounds, loft, true);
  const bottom = bounds.y + bounds.height;
  const screenBottom = screenY(bottom, placed.anchorY, placed.scale, placed.targetY);
  assert.ok(screenBottom >= loft.deskEdge, `crop ends at ${screenBottom}, desk ${loft.deskEdge}`);
  const head = cue.head * placed.scale;
  assert.ok(head >= 0.2 && head <= 0.36, `head ${head}`);
  assert.equal(deskSampleY(loft.deskEdge - 0.01, loft.deskEdge, loft.woodTop), null);
  const atEdge = deskSampleY(loft.deskEdge, loft.deskEdge, loft.woodTop);
  assert.ok(atEdge !== null && Math.abs(atEdge - loft.woodTop) < 1e-6);
  assert.equal(deskSampleY(1, loft.deskEdge, loft.woodTop), 1);
});

test("a short crop is scaled until its edge is below the desk", () => {
  const cue = { eyeX: 0.5, eyeY: 0.3, head: 0.22 };
  const bounds = { x: 0.3, y: 0.12, width: 0.4, height: 0.28 };
  const placed = seatBehindDesk(cue, bounds, loft, true);
  const bottom = bounds.y + bounds.height;
  const screenBottom = screenY(bottom, placed.anchorY, placed.scale, placed.targetY);
  assert.ok(screenBottom >= loft.deskEdge - 1e-6, `short crop ends at ${screenBottom}`);
});

test("there are a dim office and a bright room, each with a desk", () => {
  const ids = SETS.map((set) => set.id);
  assert.ok(ids.includes("office-night"));
  assert.ok(ids.includes("white-studio"));
  assert.ok(SETS.length >= 6);
  for (const id of ["hotel-room", "comfy-cafe", "play-room"]) assert.ok(ids.includes(id), id);
  for (const set of SETS) {
    assert.ok(set.plateUrl.startsWith("/sets/"));
    assert.ok(set.foregroundUrl.startsWith("/sets/"));
    assert.ok(set.deskEdge >= 0.82 && set.deskEdge <= 0.9, set.id);
    assert.ok(set.pitchDeg < 0, set.id);
    assert.ok(set.woodTop > 0.5 && set.woodTop < 0.95, set.id);
  }
});

test("a source cut at the top stays on the frame edge and a chest-up crop sits on the bottom", () => {
  const cut = { eyeX: 0.5, eyeY: 0.22, head: 0.28 };
  const cutBounds = { x: 0.15, y: 0, width: 0.6, height: 0.72 };
  const pinned = seatBehindDesk(cut, cutBounds, loft, true, NO_DESK_FRAME, 0.5);
  assert.ok(pinned.scale >= 1, `scale ${pinned.scale}`);
  const top = screenY(cutBounds.y, pinned.anchorY, pinned.scale, pinned.targetY);
  const bottom = screenY(cutBounds.y + cutBounds.height, pinned.anchorY, pinned.scale, pinned.targetY);
  assert.ok(Math.abs(top) < 1e-3, `top cut at ${top}`);
  assert.ok(Math.abs(bottom - 1) < 1e-3, `bottom ${bottom}`);

  const floating = { eyeX: 0.48, eyeY: 0.32, head: 0.24 };
  const short = { x: 0.25, y: 0.12, width: 0.5, height: 0.5 };
  const chest = seatBehindDesk(floating, short, loft, true, NO_DESK_FRAME, 0.46);
  const chestBottom = screenY(short.y + short.height, chest.anchorY, chest.scale, chest.targetY);
  assert.ok(Math.abs(chestBottom - 1) < 1e-3, `chest-up bottom ${chestBottom}`);
  const chestTop = screenY(short.y, chest.anchorY, chest.scale, chest.targetY);
  assert.ok(chestTop > 0.02, "a source that clears the top is not pinned there");
});

test("a wide chest-up subject scales up and stays flush to the bottom", () => {
  const cue = { eyeX: 0.5, eyeY: 0.72, head: 0.46 };
  const bounds = { x: 0.3, y: 0.56, width: 0.4, height: 0.43 };
  const placed = seatBehindDesk(cue, bounds, loft, true, NO_DESK_FRAME, 0.62);
  assert.ok(placed.scale >= 1.5 && placed.scale <= 1.75, `wide scale ${placed.scale}`);
  const sourceBottom = Math.min(0.999, bounds.y + bounds.height);
  const bottom = screenY(sourceBottom, placed.anchorY, placed.scale, placed.targetY);
  assert.ok(Math.abs(bottom - 1) < 1e-3, `bottom ${bottom}`);
  const top = screenY(bounds.y, placed.anchorY, placed.scale, placed.targetY);
  assert.ok(top >= -1e-3, `top ${top} stays in the frame`);
  const srcAtFrameTop = placed.anchorY - placed.targetY / placed.scale;
  assert.ok(srcAtFrameTop >= -0.02, `source at the frame top is ${srcAtFrameTop}`);
});

test("a medium chest-up subject under 0.65 tall is not shrunk", () => {
  const cue = { eyeX: 0.5, eyeY: 0.5, head: 0.5 };
  const bounds = { x: 0.12, y: 0.36, width: 0.7, height: 0.6 };
  const placed = seatBehindDesk(cue, bounds, loft, true, NO_DESK_FRAME, 0.8);
  assert.ok(placed.scale >= 1, `scale ${placed.scale}`);
  const sourceBottom = Math.min(0.999, bounds.y + bounds.height);
  const bottom = screenY(sourceBottom, placed.anchorY, placed.scale, placed.targetY);
  assert.ok(Math.abs(bottom - 1) < 1e-3, `bottom ${bottom}`);

  const close = seatBehindDesk(
    { eyeX: 0.5, eyeY: 0.28, head: 0.5 },
    { x: 0.08, y: 0.04, width: 0.84, height: 0.92 },
    loft,
    true,
    NO_DESK_FRAME,
    0.7,
  );
  assert.ok(close.scale < 1, `a tall crop can still come in, scale ${close.scale}`);
});

test("noisy wide-shot boxes stay above the scale floor across frames", () => {
  const heights = [0.42, 0.44, 0.78, 0.41, 0.91, 0.43, 0.4];
  const hold: MatteHeightHold = { height: null };
  let placement = { ...IDENTITY_PLACEMENT };
  const scales: number[] = [];
  for (const mix of [0.22, 1]) {
    hold.height = null;
    placement = { ...IDENTITY_PLACEMENT };
    for (const height of heights) {
      const bounds = { x: 0.3, y: Math.max(0, 0.99 - height), width: 0.36, height };
      const cue = { eyeX: 0.5, eyeY: bounds.y + height * 0.4, head: 0.46 };
      placement = stepPlacement(placement, hold, cue, bounds, loft, true, NO_DESK_FRAME, 0.7, mix);
      scales.push(placement.scale);
      if (mix === 1) {
        const sourceBottom = Math.min(0.999, bounds.y + bounds.height);
        const bottom = screenY(sourceBottom, placement.anchorY, placement.scale, placement.targetY);
        assert.ok(Math.abs(bottom - 1) < 0.02, `height ${height} bottom ${bottom}`);
      }
    }
  }
  for (const scale of scales) assert.ok(scale >= 1.5, `scale ${scale} from ${scales.map((n) => n.toFixed(2)).join(",")}`);

  const tall: MatteHeightHold = { height: null };
  let close = { ...IDENTITY_PLACEMENT };
  for (let i = 0; i < 6; i++) {
    close = stepPlacement(
      close,
      tall,
      { eyeX: 0.5, eyeY: 0.28, head: 0.5 },
      { x: 0.08, y: 0.04, width: 0.84, height: 0.92 },
      loft,
      true,
      NO_DESK_FRAME,
      0.7,
      1,
    );
  }
  assert.ok(close.scale < 1, `a steady tall crop can still come in, scale ${close.scale}`);
});

test("camera match off does not move the seat", () => {
  const off = seatBehindDesk({ eyeX: 0.5, eyeY: 0.3, head: 0.2 }, { x: 0.2, y: 0.1, width: 0.4, height: 0.8 }, loft, false);
  assert.deepEqual(off, IDENTITY_PLACEMENT);
});

test("a torso that runs off the frame does not count as hands on the desk", () => {
  const w = 60;
  const h = 80;
  const mask = new Float32Array(w * h);
  for (let y = 8; y < 78; y++) {
    for (let x = 16; x < 44; x++) mask[y * w + x] = 1;
  }
  assert.equal(handsForward(mask, w, h), false);
});
