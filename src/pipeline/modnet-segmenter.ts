import { confidenceToBytes, boundsOf, fillSmallHoles, keepCore, keepLargestComponent, trimForegroundProp } from "./mask.ts";
import type { MatteTarget, PersonSegmenter, SegmenterStatus, SegmentResult } from "./segmenter.ts";

const MODEL_URL = "/models/modnet.onnx";

/**
 * MODNet portrait matting. The weights are the Apache-2.0 ONNX export
 * (input `input`, output `output`), self-hosted. Soft alpha, person high.
 * Shortest edge 512, both sides a multiple of 32, normalised to [-1, 1].
 */
type OrtWasm = typeof import("onnxruntime-web/wasm");

export class ModNetSegmenter implements PersonSegmenter {
  readonly id = "modnet";
  private ort: OrtWasm | null = null;
  private session: import("onnxruntime-web/wasm").InferenceSession | null = null;
  private inputName = "input";
  private outputName = "output";
  private canvas: OffscreenCanvas | null = null;
  private ctx: OffscreenCanvasRenderingContext2D | null = null;
  private detail = "wasm";

  constructor(private readonly backend: "wasm" | "webgpu" = "wasm") {}

  async load(): Promise<void> {
    if (this.session) return;
    const threads =
      typeof crossOriginIsolated === "boolean" && crossOriginIsolated
        ? Math.min(4, navigator.hardwareConcurrency || 1)
        : 1;
    if (this.backend === "webgpu") {
      const ort = (await import("onnxruntime-web/webgpu")) as OrtWasm;
      this.ort = ort;
      ort.env.wasm.wasmPaths = {
        wasm: new URL("/ort/ort-wasm-simd-threaded.jsep.wasm", location.origin).href,
        mjs: new URL("/ort/ort-wasm-simd-threaded.jsep.mjs", location.origin).href,
      };
      ort.env.wasm.numThreads = threads;
      ort.env.wasm.simd = true;
      ort.env.wasm.proxy = false;
      this.session = await ort.InferenceSession.create(MODEL_URL, {
        executionProviders: ["webgpu", "wasm"],
        graphOptimizationLevel: "all",
      });
      this.detail = "webgpu";
    } else {
      const ort = await import("onnxruntime-web/wasm");
      this.ort = ort;
      ort.env.wasm.wasmPaths = {
        wasm: new URL("/ort/ort-wasm-simd-threaded.wasm", location.origin).href,
        mjs: new URL("/ort/ort-wasm-simd-threaded.mjs", location.origin).href,
      };
      ort.env.wasm.numThreads = threads;
      ort.env.wasm.simd = true;
      ort.env.wasm.proxy = false;
      this.session = await ort.InferenceSession.create(MODEL_URL, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      this.detail = threads > 1 ? `wasm · ${threads} threads` : "wasm";
    }
    this.inputName = this.session.inputNames[0] ?? "input";
    this.outputName = this.session.outputNames[0] ?? "output";
  }

  getStatus(): SegmenterStatus {
    return { ready: this.session !== null, degraded: false, detail: this.detail };
  }

  async segment(frame: ImageBitmap, _timestampMs: number, target: MatteTarget): Promise<SegmentResult | null> {
    const session = this.session;
    const ort = this.ort;
    if (!session || !ort) return null;
    const started = performance.now();
    try {
      const { data, w, h } = this.pixelsFor(frame);
      const tensor = new ort.Tensor("float32", data, [1, 3, h, w]);
      const outputs = await session.run({ [this.inputName]: tensor });
      const output = outputs[this.outputName];
      if (!output) return null;
      const mask = readAlpha(output);
      if (mask.length !== w * h) return null;
      keepLargestComponent(mask, w, h);
      fillSmallHoles(mask, w, h);
      keepCore(mask, w, h);
      trimForegroundProp(mask, w, h);
      const matte = target.uploadConfidence(confidenceToBytes(mask), w, h);
      return {
        matte,
        confidence: mask,
        maskWidth: w,
        maskHeight: h,
        bounds: boundsOf(mask, w, h),
        inferenceMs: performance.now() - started,
      };
    } catch (error) {
      this.detail = error instanceof Error ? error.message : "MODNet failed";
      return null;
    }
  }

  dispose(): void {
    const session = this.session;
    this.session = null;
    this.ort = null;
    if (session) void session.release();
  }

  private pixelsFor(frame: ImageBitmap): { data: Float32Array; w: number; h: number } {
    const { w, h } = modelSize(frame.width, frame.height);
    if (!this.canvas || this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas = new OffscreenCanvas(w, h);
      this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    }
    const ctx = this.ctx;
    if (!ctx) throw new Error("Could not read the frame for MODNet");
    ctx.drawImage(frame, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const n = w * h;
    const data = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      data[i] = (rgba[o]! / 255 - 0.5) / 0.5;
      data[n + i] = (rgba[o + 1]! / 255 - 0.5) / 0.5;
      data[2 * n + i] = (rgba[o + 2]! / 255 - 0.5) / 0.5;
    }
    return { data, w, h };
  }
}

function modelSize(width: number, height: number): { w: number; h: number } {
  const short = Math.min(width, height);
  const scale = 512 / Math.max(1, short);
  const round32 = (n: number) => Math.max(32, Math.round(n / 32) * 32);
  return { w: round32(width * scale), h: round32(height * scale) };
}

function readAlpha(tensor: { dims: readonly number[]; data: unknown }): Float32Array {
  const raw = tensor.data;
  if (!(raw instanceof Float32Array)) throw new Error("MODNet matte was not float32");
  const dims = tensor.dims;
  const count = dims.reduce((n, d) => n * d, 1);
  const mask = new Float32Array(count);
  mask.set(raw.subarray(0, count));
  let peak = 0;
  for (let i = 0; i < mask.length; i += 64) peak = Math.max(peak, mask[i] ?? 0);
  if (peak > 1.5) {
    for (let i = 0; i < mask.length; i++) mask[i] = (mask[i] ?? 0) / 255;
  }
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ?? 0;
    mask[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return mask;
}
