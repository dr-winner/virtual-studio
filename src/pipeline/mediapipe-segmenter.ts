import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import { boundsOf, confidenceToBytes, fillSmallHoles, invertInPlace, keepCore, keepLargestComponent, shouldInvertMask, trimForegroundProp } from "./mask.ts";
import { applyLiftLut, buildLiftLut, meanSrgbLuma, needsLumaLift } from "./precondition.ts";
import type { MatteTarget, PersonSegmenter, SegmenterStatus, SegmentResult } from "./segmenter.ts";

const WASM_BASE = "/wasm";
const MODEL_URL = "/models/selfie_segmenter.tflite";

/**
 * MediaPipe selfie segmenter (Apache-2.0), general 256² model.
 * Wasm and the tflite file are served from this origin, pinned in SHA256SUMS.
 * The GPU delegate is MediaPipe's own WebGL2 context. The matte is read back
 * at 256² and uploaded into the compositor, which is the matte the contract returns.
 */
export class MediaPipeSelfieSegmenter implements PersonSegmenter {
  readonly id = "mediapipe-selfie";
  private segmenter: ImageSegmenter | null = null;
  private status: SegmenterStatus = { ready: false, degraded: false };
  private invert: boolean | null = null;
  private invertVotes = 0;
  private retuned = false;
  private fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
  private probeCanvas: OffscreenCanvas | null = null;
  private probeCtx: OffscreenCanvasRenderingContext2D | null = null;
  private liftCanvas: OffscreenCanvas | null = null;
  private liftCtx: OffscreenCanvasRenderingContext2D | null = null;
  private readonly liftLut = buildLiftLut();

  async load(): Promise<void> {
    if (this.segmenter) return;
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    this.fileset = fileset;
    const probe = await probeBitmap();
    try {
      const gpu = await createSegmenter(fileset, "GPU");
      await timeSegment(gpu, probe, 30);
      const gpuMs = await timeSegment(gpu, probe, 60);
      if (gpuMs <= 45) {
        this.segmenter = gpu;
        this.status = { ready: true, degraded: false, detail: "GPU delegate" };
        return;
      }
      try {
        const cpu = await createSegmenter(fileset, "CPU");
        await timeSegment(cpu, probe, 30);
        const cpuMs = await timeSegment(cpu, probe, 60);
        if (cpuMs + 8 < gpuMs) {
          gpu.close();
          this.segmenter = cpu;
          this.status = { ready: true, degraded: true, detail: "CPU delegate" };
          return;
        }
        cpu.close();
      } catch {
        // CPU graph failed to start. Keep the GPU delegate we already timed.
      }
      this.segmenter = gpu;
      this.status = { ready: true, degraded: false, detail: "GPU delegate" };
    } catch {
      this.segmenter = await createSegmenter(fileset, "CPU");
      this.status = { ready: true, degraded: true, detail: "CPU delegate" };
    } finally {
      probe.close();
    }
  }

  getStatus(): SegmenterStatus {
    return this.status;
  }

  segment(frame: ImageBitmap, timestampMs: number, target: MatteTarget): SegmentResult | null {
    if (!this.segmenter || !this.status.ready) return null;
    const started = performance.now();
    let result: ReturnType<ImageSegmenter["segmentForVideo"]> | null = null;
    try {
      const source = this.sourceForSegmenter(frame);
      try {
        result = this.segmenter.segmentForVideo(source, timestampMs);
      } catch (error) {
        if (source === frame) throw error;
        result = this.segmenter.segmentForVideo(frame, timestampMs);
      }
      const masks = result.confidenceMasks;
      if (!masks?.length) return null;
      let best: { data: Float32Array; width: number; height: number; score: number } | null = null;
      for (const mask of masks) {
        const width = mask.width;
        const height = mask.height;
        const data = new Float32Array(mask.getAsFloat32Array());
        if (data.length !== width * height) continue;
        const score = personScore(data, width, height);
        if (!best || score > best.score) best = { data, width, height, score };
      }
      if (!best) return null;
      this.applyInvert(best.data, best.width, best.height);
      keepLargestComponent(best.data, best.width, best.height);
      fillSmallHoles(best.data, best.width, best.height);
      keepCore(best.data, best.width, best.height);
      trimForegroundProp(best.data, best.width, best.height);
      const bounds = boundsOf(best.data, best.width, best.height);
      const matte = target.uploadConfidence(confidenceToBytes(best.data), best.width, best.height);
      return {
        matte,
        confidence: best.data,
        maskWidth: best.width,
        maskHeight: best.height,
        bounds,
        inferenceMs: performance.now() - started,
      };
    } catch {
      this.status = { ...this.status, degraded: true, detail: "segmentation error" };
      return null;
    } finally {
      result?.close();
    }
  }

  /**
   * The idle GPU probe can look fine while a live frame, sharing the GPU with
   * the compositor, does not. If live inference is slow, time the CPU delegate
   * and keep it when it is actually faster.
   */
  async retune(samplesMs: number[]): Promise<void> {
    if (this.retuned || this.status.degraded || !this.fileset || !this.segmenter) return;
    this.retuned = true;
    const sorted = [...samplesMs].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    if (samplesMs.length < 4 || median < 70) return;
    const probe = await probeBitmap(640, 360);
    try {
      const cpu = await createSegmenter(this.fileset, "CPU");
      await timeSegment(cpu, probe, 30);
      const cpuMs = await timeSegment(cpu, probe, 60);
      if (cpuMs + 8 < median) {
        this.segmenter.close();
        this.segmenter = cpu;
        this.status = { ready: true, degraded: true, detail: "CPU delegate" };
        return;
      }
      cpu.close();
    } catch {
      // The GPU delegate stays. A failed CPU graph is not a camera failure.
    } finally {
      probe.close();
    }
  }

  dispose(): void {
    this.segmenter?.close();
    this.segmenter = null;
    this.status = { ready: false, degraded: false };
  }

  /**
   * Dim frames go to MediaPipe through a lifted offscreen canvas. The bitmap
   * the compositor draws is not touched.
   */
  private sourceForSegmenter(frame: ImageBitmap): ImageBitmap | OffscreenCanvas {
    const probeW = 96;
    const probeH = Math.max(1, Math.round((probeW * frame.height) / Math.max(frame.width, 1)));
    if (!this.probeCanvas || this.probeCanvas.width !== probeW || this.probeCanvas.height !== probeH) {
      this.probeCanvas = new OffscreenCanvas(probeW, probeH);
      this.probeCtx = this.probeCanvas.getContext("2d", { willReadFrequently: true });
    }
    const probe = this.probeCtx;
    if (!probe) return frame;
    probe.drawImage(frame, 0, 0, probeW, probeH);
    const mean = meanSrgbLuma(probe.getImageData(0, 0, probeW, probeH).data);
    if (!needsLumaLift(mean)) return frame;
    const w = frame.width;
    const h = frame.height;
    if (w < 2 || h < 2) return frame;
    if (!this.liftCanvas || this.liftCanvas.width !== w || this.liftCanvas.height !== h) {
      this.liftCanvas = new OffscreenCanvas(w, h);
      this.liftCtx = this.liftCanvas.getContext("2d", { willReadFrequently: true });
    }
    const ctx = this.liftCtx;
    if (!ctx || !this.liftCanvas) return frame;
    ctx.drawImage(frame, 0, 0, w, h);
    const image = ctx.getImageData(0, 0, w, h);
    applyLiftLut(image.data, this.liftLut);
    ctx.putImageData(image, 0, 0);
    return this.liftCanvas;
  }

  private applyInvert(data: Float32Array, width: number, height: number): void {
    const wantsInvert = shouldInvertMask(data, width, height);
    if (this.invert === null) {
      this.invertVotes += wantsInvert ? 1 : -1;
      if (Math.abs(this.invertVotes) >= 4) this.invert = this.invertVotes > 0;
    }
    if (this.invert ?? wantsInvert) invertInPlace(data);
  }
}

type Delegate = "GPU" | "CPU";

async function createSegmenter(fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, delegate: Delegate) {
  return ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
}

async function probeBitmap(width = 320, height = 180): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not time the segmenter");
  ctx.fillStyle = "#8a8178";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#d7b59a";
  ctx.fillRect(width * 0.38, height * 0.08, width * 0.24, height * 0.84);
  return createImageBitmap(canvas);
}

async function timeSegment(segmenter: ImageSegmenter, bitmap: ImageBitmap, timestampMs: number): Promise<number> {
  const started = performance.now();
  const result = segmenter.segmentForVideo(bitmap, timestampMs);
  result.close();
  return performance.now() - started;
}

function personScore(data: Float32Array, width: number, height: number): number {
  const cx0 = Math.floor(width * 0.35);
  const cx1 = Math.ceil(width * 0.65);
  const cy0 = Math.floor(height * 0.3);
  const cy1 = Math.ceil(height * 0.7);
  let center = 0;
  let cn = 0;
  for (let y = cy0; y < cy1; y++) {
    for (let x = cx0; x < cx1; x++) {
      center += data[y * width + x] ?? 0;
      cn++;
    }
  }
  return cn ? center / cn : 0;
}
