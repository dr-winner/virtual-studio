import type { Bounds } from "./mask.ts";

/** Shape a later WebGPU matte would expose. The M0 compositor does not consume it. */
export interface GpuTextureLike {
  readonly width: number;
  readonly height: number;
}

export type SegmenterStatus = {
  ready: boolean;
  degraded: boolean;
  detail?: string;
};

/**
 * Matte for one frame.
 * The WebGL2 baseline uploads into the compositor's context.
 * `gpu-texture` is the WebGPU slot for a later speed path.
 * ImageBitmap is the fallback when neither GPU upload is available.
 */
export type Matte =
  | { kind: "webgl-texture"; texture: WebGLTexture; width: number; height: number }
  | { kind: "gpu-texture"; texture: GpuTextureLike; width: number; height: number }
  | { kind: "image-bitmap"; bitmap: ImageBitmap; width: number; height: number };

export type SegmentResult = {
  matte: Matte;
  /** Frame-scoped person confidence, row-major, 0–1. Drop it after this frame. */
  confidence: Float32Array;
  maskWidth: number;
  maskHeight: number;
  bounds: Bounds | null;
  inferenceMs: number;
};

export interface MatteTarget {
  uploadConfidence(pixels: Uint8Array, width: number, height: number): Matte;
}

/**
 * Swappable person segmenter. Frame in, matte out.
 * Implementations must not publish the camera frame or retain face templates.
 */
export interface PersonSegmenter {
  readonly id: string;
  load(): Promise<void>;
  getStatus(): SegmenterStatus;
  segment(frame: ImageBitmap, timestampMs: number, target: MatteTarget): SegmentResult | null | Promise<SegmentResult | null>;
  /** Optional. Recent inference times, so a delegate can be swapped for a faster one. */
  retune?(samplesMs: number[]): Promise<void>;
  dispose(): void;
}

export type SegmenterId = "modnet" | "mediapipe-selfie";

/** Auto follows the device. The other two pin a model for an A/B. */
export type SegmenterChoice = "auto" | SegmenterId;

export const DEFAULT_SEGMENTER: SegmenterChoice = "auto";

/** Above this median, auto leaves MODNet for MediaPipe. A manual pin does not. */
export const AUTO_SEGMENT_MS = 42;

export const SEGMENTER_CHOICES: { id: SegmenterChoice; label: string; testId: string }[] = [
  { id: "auto", label: "Auto", testId: "segmenter-auto" },
  { id: "modnet", label: "MODNet", testId: "segmenter-modnet" },
  { id: "mediapipe-selfie", label: "MediaPipe", testId: "segmenter-mediapipe" },
];

export function shouldFallBack(samplesMs: number[], limit = AUTO_SEGMENT_MS): boolean {
  if (samplesMs.length < 6) return false;
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return median > limit;
}

/** True when this browser can create a WebGPU adapter. */
type GpuNavigator = Navigator & {
  gpu?: { requestAdapter: () => Promise<unknown> };
};

export async function webGpuAvailable(): Promise<boolean> {
  const gpu = (navigator as GpuNavigator).gpu;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}

export async function createSegmenter(name: SegmenterId, webgpu = false): Promise<PersonSegmenter> {
  if (name === "modnet") {
    const { ModNetSegmenter } = await import("./modnet-segmenter.ts");
    return new ModNetSegmenter(webgpu ? "webgpu" : "wasm");
  }
  if (name === "mediapipe-selfie") {
    const { MediaPipeSelfieSegmenter } = await import("./mediapipe-segmenter.ts");
    return new MediaPipeSelfieSegmenter();
  }
  const unknown: never = name;
  throw new Error(`Unknown segmenter ${String(unknown)}`);
}
