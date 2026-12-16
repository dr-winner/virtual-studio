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
  segment(frame: ImageBitmap, timestampMs: number, target: MatteTarget): SegmentResult | null;
  /** Optional. Recent inference times, so a delegate can be swapped for a faster one. */
  retune?(samplesMs: number[]): Promise<void>;
  dispose(): void;
}

export type SegmenterName = "mediapipe-selfie";

export async function createSegmenter(name: SegmenterName = "mediapipe-selfie"): Promise<PersonSegmenter> {
  if (name === "mediapipe-selfie") {
    const { MediaPipeSelfieSegmenter } = await import("./mediapipe-segmenter.ts");
    return new MediaPipeSelfieSegmenter();
  }
  const unknown: never = name;
  throw new Error(`Unknown segmenter ${String(unknown)}`);
}
