import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDeviceReport, percentile, type DeviceReportInput } from "../src/pipeline/device-report.ts";

test("percentile interpolates an ordered sample", () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([8], 95), 8);
  assert.equal(percentile([10, 20, 30, 40, 50], 50), 30);
  assert.equal(percentile([10, 20, 30, 40, 50], 95), 48);
});

function sample(partial: Partial<DeviceReportInput> = {}): DeviceReportInput {
  return {
    userAgent: "TestBrowser/1",
    webgpu: false,
    choice: "auto",
    segmenterId: "mediapipe-selfie",
    runtime: "mediapipe",
    degraded: true,
    fellBack: false,
    outputWidth: 1280,
    outputHeight: 720,
    cssWidth: 390,
    cssHeight: 219,
    devicePixelRatio: 3,
    inputWidth: 1280,
    inputHeight: 720,
    quality: 0,
    durationSec: 20,
    frameMs: [100, 200],
    segmentMs: [80, 120],
    compositeMs: [10, 30],
    compositeGpu: 2,
    compositeCpu: 0,
    events: [],
    ...partial,
  };
}

test("the report names Auto's pick, the slow tail, and that nothing was sent", () => {
  const text = formatDeviceReport(sample());
  assert.match(text, /browser: TestBrowser\/1/);
  assert.match(text, /webgpu: no/);
  assert.match(text, /segmenter: Auto picked MediaPipe/);
  assert.match(text, /runtime: MediaPipe CPU/);
  assert.match(text, /output: 1280x720/);
  assert.match(text, /input: 1280x720/);
  assert.match(text, /fps p50: 7\.5/);
  assert.match(text, /fps p95: 9\.8/);
  assert.match(text, /segmentation ms p50: 100\.0/);
  assert.match(text, /segmentation ms p95: 118\.0/);
  assert.match(text, /composite ms p95: 29\.0/);
  assert.match(text, /composite timing: gpu/);
  assert.match(text, /fallbacks:\n- none/);
  assert.match(text, /This report was not sent anywhere/);
  assert.doesNotMatch(text, /https?:\/\//);
});

test("a pinned model and a fallback event stay in the text", () => {
  const text = formatDeviceReport(
    sample({
      webgpu: true,
      choice: "modnet",
      segmenterId: "modnet",
      runtime: "wasm",
      degraded: false,
      fellBack: false,
      events: ["4.2s Auto left MODNet for MediaPipe"],
    }),
  );
  assert.match(text, /webgpu: yes/);
  assert.match(text, /segmenter: pinned MODNet/);
  assert.match(text, /runtime: MODNet wasm/);
  assert.match(text, /- 4\.2s Auto left MODNet for MediaPipe/);
});
