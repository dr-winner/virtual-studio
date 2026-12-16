/** How long a device report watches the active input. Nothing leaves the page. */
export const DEVICE_REPORT_MS = 20_000;

export type DeviceReportInput = {
  userAgent: string;
  webgpu: boolean;
  choice: "auto" | "modnet" | "mediapipe-selfie";
  segmenterId: string;
  runtime: "webgpu" | "wasm" | "mediapipe";
  degraded: boolean;
  fellBack: boolean;
  outputWidth: number;
  outputHeight: number;
  cssWidth: number;
  cssHeight: number;
  devicePixelRatio: number;
  inputWidth: number;
  inputHeight: number;
  quality: number;
  durationSec: number;
  frameMs: number[];
  segmentMs: number[];
  compositeMs: number[];
  compositeGpu: number;
  compositeCpu: number;
  events: string[];
};

/** Linear percentile. p is 0–100. An empty list is null. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0 || p < 0 || p > 100) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const only = sorted[0];
  if (sorted.length === 1 || only === undefined) return only ?? null;
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const left = sorted[lo] ?? 0;
  const right = sorted[hi] ?? left;
  return left + (right - left) * (rank - lo);
}

function num(value: number | null): string {
  if (value === null || Number.isNaN(value)) return "n/a";
  return value.toFixed(1);
}

function segmenterName(id: string): string {
  if (id === "modnet") return "MODNet";
  if (id === "mediapipe-selfie") return "MediaPipe";
  return id || "none";
}

function segmenterLine(input: DeviceReportInput): string {
  const name = segmenterName(input.segmenterId);
  if (input.choice === "auto") {
    return input.fellBack ? `Auto picked ${name} after a fallback` : `Auto picked ${name}`;
  }
  return `pinned ${name}`;
}

function runtimeLine(input: DeviceReportInput): string {
  if (input.runtime === "webgpu") return "MODNet WebGPU";
  if (input.runtime === "wasm") return "MODNet wasm";
  return input.degraded ? "MediaPipe CPU" : "MediaPipe GPU";
}

function timingLine(input: DeviceReportInput): string {
  if (input.compositeGpu > 0 && input.compositeCpu === 0) return "gpu";
  if (input.compositeCpu > 0 && input.compositeGpu === 0) return "cpu";
  if (input.compositeGpu === 0 && input.compositeCpu === 0) return "n/a";
  return `mixed gpu ${input.compositeGpu} cpu ${input.compositeCpu}`;
}

/** Plain text the owner can copy. It is not posted, stored, or fetched. */
export function formatDeviceReport(input: DeviceReportInput): string {
  const fps = input.frameMs.filter((ms) => ms > 0).map((ms) => 1000 / ms);
  const events = input.events.length > 0 ? input.events.map((event) => `- ${event}`) : ["- none"];
  return [
    "Virtual studio device report",
    `duration: ${input.durationSec.toFixed(1)} s`,
    `browser: ${input.userAgent}`,
    `webgpu: ${input.webgpu ? "yes" : "no"}`,
    `segmenter: ${segmenterLine(input)}`,
    `runtime: ${runtimeLine(input)}`,
    `output: ${input.outputWidth}x${input.outputHeight}`,
    `css: ${Math.round(input.cssWidth)}x${Math.round(input.cssHeight)} @${input.devicePixelRatio.toFixed(2)}x`,
    `input: ${input.inputWidth}x${input.inputHeight}`,
    `quality: ${input.quality}`,
    `frames: ${input.frameMs.length}`,
    `fps p50: ${num(percentile(fps, 50))}`,
    `fps p95: ${num(percentile(fps, 95))}`,
    `frame ms p50: ${num(percentile(input.frameMs, 50))}`,
    `frame ms p95: ${num(percentile(input.frameMs, 95))}`,
    `segmentation ms p50: ${num(percentile(input.segmentMs, 50))}`,
    `segmentation ms p95: ${num(percentile(input.segmentMs, 95))}`,
    `composite ms p50: ${num(percentile(input.compositeMs, 50))}`,
    `composite ms p95: ${num(percentile(input.compositeMs, 95))}`,
    `composite timing: ${timingLine(input)}`,
    "fallbacks:",
    ...events,
    "note: fps p95 is the faster end of the frame rates. millisecond p95 is the slower end.",
    "This report was not sent anywhere.",
  ].join("\n");
}
