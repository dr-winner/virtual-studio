import assert from "node:assert/strict";
import { test } from "node:test";
import { deskDisabled, deskRequested, fileInputUrl, frameRequested, offlineRequested, segmenterRequested, setRequested } from "../src/ui/file-input.ts";

const page = "http://127.0.0.1:4173/";

test("a same-origin path is the video to play", () => {
  assert.equal(
    fileInputUrl(`${page}?input=/fixtures/mixkit-4834-desk.mp4`),
    "http://127.0.0.1:4173/fixtures/mixkit-4834-desk.mp4",
  );
  assert.equal(
    fileInputUrl(`${page}?input=${encodeURIComponent("/fixtures/mixkit-10457-call.mp4")}`),
    "http://127.0.0.1:4173/fixtures/mixkit-10457-call.mp4",
  );
  assert.equal(
    fileInputUrl("http://127.0.0.1:4173/studio/?input=clips/take.mp4"),
    "http://127.0.0.1:4173/studio/clips/take.mp4",
  );
});

test("offline and segmenter params stay on this origin", () => {
  assert.equal(offlineRequested(`${page}?offline=1&input=/fixtures/mixkit-4834-desk.mp4`), true);
  assert.equal(offlineRequested(page), false);
  assert.equal(frameRequested(`${page}?frame=close`), "close");
  assert.equal(frameRequested(`${page}?frame=cinema`), null);
  assert.equal(deskDisabled(`${page}?desk=0`), true);
  assert.equal(deskDisabled(page), false);
  assert.equal(deskRequested(`${page}?desk=1`), true);
  assert.equal(deskRequested(page), false);
  assert.equal(segmenterRequested(`${page}?segmenter=mediapipe-selfie`), "mediapipe-selfie");
  assert.equal(segmenterRequested(`${page}?segmenter=other`), null);
  assert.equal(setRequested(`${page}?set=comfy-cafe`), "comfy-cafe");
  assert.equal(setRequested(`${page}?set=loft-window`), "loft-window");
  assert.equal(setRequested(`${page}?set=nope`), null);
  assert.equal(setRequested(page), null);
});

test("a missing param stays on the camera buttons", () => {
  assert.equal(fileInputUrl(page), null);
  assert.equal(fileInputUrl(`${page}?light=day`), null);
});

test("another origin, a blank value, and a non-http URL are refused", () => {
  assert.equal(fileInputUrl(`${page}?input=`), null);
  assert.equal(fileInputUrl(`${page}?input=%20`), null);
  assert.equal(fileInputUrl(`${page}?input=https://example.com/a.mp4`), null);
  assert.equal(fileInputUrl(`${page}?input=blob:http://127.0.0.1:4173/uuid`), null);
  assert.equal(fileInputUrl(`${page}?input=javascript:alert(1)`), null);
  assert.equal(fileInputUrl("not a url"), null);
});
