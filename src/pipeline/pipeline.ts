import { analyzePerson, analyzePlate, clampNoise, defocusFor } from "./analyze.ts";
import { CaptureSession } from "./capture.ts";
import { displayFor, initialFailState, noteDrop, noteFailure, noteGood, noteStart, noteUserStop, type FailState, type Mode } from "./fail-closed.ts";
import { defaultFeatures, type RealismFeatures } from "./features.ts";
import { labTransfer, lerpLab, type Lab, type LabStats } from "./lab.ts";
import { portraitCue, type Bounds, type PortraitCue } from "./mask.ts";
import { ProgramOutput } from "./output.ts";
import { IDENTITY_PLACEMENT, lerpPlacement, placementFor, type Placement } from "./placement.ts";
import { initialQuality, qualitySettings, stepQuality, type QualityClock, type QualityLevel } from "./quality.ts";
import { createSegmenter, DEFAULT_SEGMENTER, type PersonSegmenter, type SegmenterName } from "./segmenter.ts";
import { setById, SETS, type SetVariant } from "./sets.ts";
import { WebGL2Compositor } from "./webgl-compositor.ts";

export type Indicator = "off" | "camera" | "test" | "recording";

export type StudioStatus = {
  mode: Mode;
  indicator: Indicator;
  ready: boolean;
  degraded: boolean;
  detail: string;
  backend: "webgl2" | "none";
  fps: number;
  segmentMs: number;
  compositeMs: number;
  compositeTiming: "gpu" | "cpu";
  quality: QualityLevel;
  variantId: string;
  segmenterId: string;
  recording: boolean;
  message: string;
  matteView: boolean;
  features: RealismFeatures;
};

const FIXTURES = {
  desk: "/fixtures/mixkit-4834-desk.mp4",
  call: "/fixtures/mixkit-10457-call.mp4",
} as const;

export type FixtureId = keyof typeof FIXTURES;

export class VirtualStudio {
  private readonly output: ProgramOutput;
  private compositor: WebGL2Compositor | null = null;
  private segmenter: PersonSegmenter | null = null;
  private readonly segmenters = new Map<string, PersonSegmenter>();
  private segmenterName: SegmenterName = DEFAULT_SEGMENTER;
  private readonly capture = new CaptureSession();
  private fail: FailState = initialFailState();
  private features = defaultFeatures();
  private variant: SetVariant = SETS[0]!;
  private matteView = false;
  private message = "The camera stays on this machine. Nothing is uploaded.";
  private running = false;
  private session = 0;
  private raf = 0;
  private busy = false;
  private quality: QualityClock = initialQuality(0);
  private frameTimes: number[] = [];
  private segmentTick = 0;
  private lastBounds: Bounds | null = null;
  private lastCue: PortraitCue | null = null;
  private placement: Placement = { ...IDENTITY_PLACEMENT };
  private labScale: Lab = [1, 1, 1];
  private labShift: Lab = [0, 0, 0];
  private plateStats = new Map<string, { lab: LabStats; noise: number }>();
  private personNoise = 0.02;
  private defocus = 0.22;
  private lastSegmentMs = 0;
  private segmentSamples: number[] = [];
  private askedRetune = false;
  private lastCompositeMs = 0;
  private compositeTiming: "gpu" | "cpu" = "cpu";
  private fps = 0;
  private fpsFrames = 0;
  private fpsWindow = 0;
  private lastTick = 0;
  private lastBitmapAt = 0;
  private lastMissAt = 0;
  private resetHistory = true;
  private historyGen = 0;
  private recordTimer = 0;
  private readyPromise: Promise<void> | null = null;
  private readonly listeners = new Set<(status: StudioStatus) => void>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    segmenter?: PersonSegmenter,
  ) {
    this.output = new ProgramOutput(canvas);
    if (segmenter) {
      this.segmenter = segmenter;
      this.segmenters.set(segmenter.id, segmenter);
      if (segmenter.id === "modnet" || segmenter.id === "mediapipe-selfie") this.segmenterName = segmenter.id;
    }
  }

  async setSegmenter(name: SegmenterName): Promise<void> {
    await this.ensureReady();
    if (this.segmenterName === name && this.segmenter?.getStatus().ready) return;
    const previousName = this.segmenterName;
    const previous = this.segmenter;
    this.message = "Loading the matte model…";
    this.emit();
    try {
      const next = await this.loadSegmenter(name);
      this.segmenter = next;
      this.segmenterName = name;
      this.resetHistory = true;
      this.historyGen++;
      this.lastCue = null;
      this.askedRetune = false;
      this.segmentSamples = [];
      this.message = "";
    } catch (error) {
      this.segmenter = previous;
      this.segmenterName = previousName;
      this.message = error instanceof Error ? error.message : "The matte model did not load.";
    }
    this.emit();
  }

  subscribe(listener: (status: StudioStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status());
    return () => this.listeners.delete(listener);
  }

  getOutputStream(): MediaStream {
    return this.output.getStream();
  }

  setVariant(id: string): void {
    this.variant = setById(id);
    void this.loadPlate(this.variant);
  }

  setFeatures(partial: Partial<RealismFeatures>): void {
    const cameraChanged = partial.camera !== undefined && partial.camera !== this.features.camera;
    this.features = { ...this.features, ...partial };
    if (cameraChanged) this.resetHistory = true;
    this.emit();
  }

  setMatteView(on: boolean): void {
    this.matteView = on;
    this.emit();
  }

  async preload(): Promise<void> {
    await this.ensureReady();
  }

  async startCamera(): Promise<void> {
    await this.begin(async () => {
      await this.capture.openCamera();
    }, "Preparing the set…");
  }

  async startFixture(id: FixtureId): Promise<void> {
    await this.begin(async () => {
      await this.capture.openFile(FIXTURES[id]);
    }, "Preparing the set…");
  }

  stop(): void {
    this.session++;
    this.running = false;
    if (this.recordTimer) window.clearTimeout(this.recordTimer);
    this.recordTimer = 0;
    if (this.output.recording) void this.output.stopClip().catch(() => undefined);
    this.capture.close();
    this.fail = noteUserStop();
    this.message = "Camera off. Nothing was uploaded.";
    this.compositor?.drawPlate();
    this.emit();
  }

  async captureStill(): Promise<Blob | null> {
    if (this.fail.mode !== "live" && this.fail.mode !== "frozen") return null;
    return this.output.captureStill();
  }

  startRecording(): void {
    if (this.fail.mode !== "live" && this.fail.mode !== "frozen") return;
    if (this.output.recording) return;
    this.output.startClip();
    this.recordTimer = window.setTimeout(() => {
      void this.finishRecording();
    }, 6000);
    this.emit();
  }

  async stopRecording(): Promise<Blob | null> {
    return this.finishRecording();
  }

  dispose(): void {
    this.session++;
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.capture.close();
    for (const segmenter of this.segmenters.values()) segmenter.dispose();
    this.segmenters.clear();
    this.segmenter = null;
  }

  private async begin(open: () => Promise<void>, preparing: string): Promise<void> {
    const token = ++this.session;
    this.fail = noteStart(this.fail);
    this.message = preparing;
    this.emit();
    try {
      await this.ensureReady();
      if (token !== this.session) return;
      if (!this.segmenter?.getStatus().ready) {
        this.fail = noteFailure(this.fail);
        this.message = "The segmentation model did not load. The camera was not started.";
        this.compositor?.drawPlate();
        this.emit();
        return;
      }
      await open();
    } catch (error) {
      if (token !== this.session) return;
      this.capture.close();
      this.fail = noteFailure(this.fail);
      this.message = error instanceof Error ? error.message : "The camera could not be started.";
      if (/denied|notallowed|permission/i.test(this.message)) {
        this.message = "Camera permission was denied. The raw camera was not shown.";
      }
      this.compositor?.drawPlate();
      this.emit();
      return;
    }
    if (token !== this.session) {
      this.capture.close();
      return;
    }
    this.running = true;
    this.lastBitmapAt = performance.now();
    this.lastTick = this.lastBitmapAt;
    this.message = "";
    this.kick();
    this.emit();
  }

  private async ensureReady(): Promise<void> {
    if (!this.readyPromise) this.readyPromise = this.boot().catch((error) => {
      this.readyPromise = null;
      throw error;
    });
    await this.readyPromise;
  }

  private async loadSegmenter(name: SegmenterName): Promise<PersonSegmenter> {
    const existing = this.segmenters.get(name);
    if (existing) {
      if (!existing.getStatus().ready) await existing.load();
      return existing;
    }
    const created = await createSegmenter(name);
    await created.load();
    this.segmenters.set(name, created);
    return created;
  }

  private async boot(): Promise<void> {
    this.compositor = new WebGL2Compositor(this.canvas);
    this.quality = initialQuality(performance.now());
    const settings = qualitySettings(this.quality.level);
    this.compositor.resize(settings.drawWidth, settings.drawHeight);
    if (!this.segmenter) this.segmenter = await this.loadSegmenter(this.segmenterName);
    else if (!this.segmenter.getStatus().ready) await this.segmenter.load();
    await this.loadPlate(this.variant);
    this.compositor.drawPlate();
    this.emit();
  }

  private async loadPlate(variant: SetVariant): Promise<void> {
    const response = await fetch(variant.plateUrl);
    if (!response.ok) throw new Error(`Could not load the set plate ${variant.id}`);
    const bitmap = await createImageBitmap(await response.blob());
    this.compositor?.setPlate(bitmap);
    const stats = analyzePlate(bitmap);
    if (stats.lab) this.plateStats.set(variant.id, { lab: stats.lab, noise: clampNoise(stats.noise) });
    bitmap.close();
    if (variant.foregroundUrl) {
      const fg = await fetch(variant.foregroundUrl);
      if (!fg.ok) throw new Error(`Could not load the set furniture ${variant.id}`);
      const fgBitmap = await createImageBitmap(await fg.blob());
      this.compositor?.setForeground(fgBitmap);
      fgBitmap.close();
    } else {
      this.compositor?.setForeground(null);
    }
    if (this.running) this.resetHistory = true;
    else this.compositor?.drawPlate();
    this.emit();
  }

  private kick(): void {
    if (this.raf) return;
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      if (!this.running || this.busy) return;
      const minDt = 1000 / qualitySettings(this.quality.level).targetFps;
      if (now - this.lastTick < minDt - 1) return;
      this.busy = true;
      void this.tick(now).finally(() => {
        this.busy = false;
      });
    };
    this.raf = requestAnimationFrame(loop);
  }

  private async tick(now: number): Promise<void> {
    const compositor = this.compositor;
    const segmenter = this.segmenter;
    if (!compositor || !segmenter) return;
    const settings = qualitySettings(this.quality.level);
    if (compositor && settings.drawWidth) {
      compositor.resize(settings.drawWidth, settings.drawHeight);
    }
    const gen = this.historyGen;
    const bitmap = await this.capture.take();
    if (!bitmap) {
      if (now - this.lastBitmapAt > 700 && now - this.lastMissAt > 700) {
        this.lastMissAt = now;
        this.fail = noteDrop(this.fail, now);
        this.afterDrop();
      }
      return;
    }
    this.lastBitmapAt = now;
    const dt = Math.min(0.25, Math.max(1 / 120, (now - this.lastTick) / 1000));
    this.lastTick = now;
    this.segmentTick++;
    const shouldSegment = this.segmentTick % settings.segmentEvery === 0;
    let inferenceMs = this.lastSegmentMs;
    if (shouldSegment) {
      if (!segmenter.getStatus().ready) {
        bitmap.close();
        this.fail = noteDrop(this.fail, now);
        this.afterDrop();
        return;
      }
      try {
        const result = await segmenter.segment(bitmap, now, compositor);
        if (!result) {
          bitmap.close();
          this.fail = noteDrop(this.fail, now);
          this.afterDrop();
          return;
        }
        inferenceMs = result.inferenceMs;
        this.lastSegmentMs = inferenceMs;
        if (this.historyGen === gen) {
          this.lastBounds = result.bounds ?? this.lastBounds;
          this.lastCue = portraitCue(result.confidence, result.maskWidth, result.maskHeight) ?? this.lastCue;
        }
        this.updateGrade(bitmap, result.confidence, result.maskWidth, result.maskHeight);
      } catch {
        bitmap.close();
        this.fail = noteDrop(this.fail, now);
        this.afterDrop();
        return;
      }
    }
    const target = placementFor(this.features.camera ? this.lastCue : null, this.lastBounds, this.variant, this.features.camera);
    this.placement = this.features.camera ? lerpPlacement(this.placement, target, 0.22) : target;
    const plate = this.plateStats.get(this.variant.id);
    let timing;
    try {
      timing = compositor.render({
        camera: bitmap,
        features: this.features,
        placement: this.placement,
        variant: this.variant,
        labScale: this.labScale,
        labShift: this.labShift,
        defocus: plate ? this.defocus : 0.22,
        grainFg: this.personNoise,
        grainPlate: plate?.noise ?? 0.012,
        radius: segmenter.id === "modnet" ? Math.min(settings.bilateralRadius, 2) : settings.bilateralRadius,
        shadowPasses: settings.shadowPasses,
        dt,
        showMatte: this.matteView,
        resetHistory: this.resetHistory,
        time: now / 1000,
        softMatte: segmenter.id === "modnet",
      });
    } finally {
      bitmap.close();
    }
    if (this.historyGen === gen) this.resetHistory = false;
    this.fail = noteGood(this.fail);
    this.lastCompositeMs = timing.gpuMs ?? timing.cpuMs;
    this.compositeTiming = timing.gpuMs !== null ? "gpu" : "cpu";
    const frameMs = inferenceMs + timing.cpuMs;
    this.frameTimes.push(frameMs);
    if (this.frameTimes.length > 24) this.frameTimes.shift();
    const next = stepQuality(this.quality, this.frameTimes, now);
    if (next.level !== this.quality.level) {
      this.quality = next;
      this.resetHistory = true;
      const resized = qualitySettings(next.level);
      compositor.resize(resized.drawWidth, resized.drawHeight);
    }
    this.segmentSamples.push(inferenceMs);
    if (this.segmentSamples.length > 8) this.segmentSamples.shift();
    const warmed = this.segmentSamples.slice(2);
    if (!this.askedRetune && warmed.length >= 5 && segmenter.retune) {
      this.askedRetune = true;
      await segmenter.retune(warmed);
    }
    this.fpsFrames++;
    if (now - this.fpsWindow > 500) {
      this.fps = (this.fpsFrames * 1000) / (now - this.fpsWindow);
      this.fpsFrames = 0;
      this.fpsWindow = now;
    }
    this.message = "";
    this.emit();
  }

  private updateGrade(bitmap: ImageBitmap, mask: Float32Array, width: number, height: number): void {
    const sample = analyzePerson(bitmap, mask, width, height);
    if (sample.coverage < 0.08 || !sample.lab) return;
    const plate = this.plateStats.get(this.variant.id);
    if (!plate) return;
    const transfer = labTransfer(sample.lab, plate.lab);
    this.labScale = lerpLab(this.labScale, transfer.scale, 0.12);
    this.labShift = lerpLab(this.labShift, transfer.shift, 0.12);
    this.personNoise = this.personNoise * 0.85 + clampNoise(sample.noise) * 0.15;
    this.defocus = this.defocus * 0.9 + defocusFor(plate.noise, this.personNoise) * 0.1;
  }

  private afterDrop(): void {
    const display = displayFor(this.fail.mode);
    if (display === "plate") this.compositor?.drawPlate();
    if (this.fail.mode === "off") {
      this.running = false;
      this.capture.close();
      this.message = "The matte stopped arriving, so the camera was turned off. The raw picture was not shown.";
    } else if (this.fail.mode === "frozen") {
      this.message = "Holding the last good frame.";
    }
    this.emit();
  }

  private async finishRecording(): Promise<Blob | null> {
    if (this.recordTimer) window.clearTimeout(this.recordTimer);
    this.recordTimer = 0;
    if (!this.output.recording) return null;
    const blob = await this.output.stopClip();
    this.emit();
    return blob;
  }

  private status(): StudioStatus {
    const segmenterStatus = this.segmenter?.getStatus();
    let indicator: Indicator = "off";
    if (this.output.recording) indicator = "recording";
    else if (this.running && this.capture.sourceKind === "camera") indicator = "camera";
    else if (this.running && this.capture.sourceKind === "file") indicator = "test";
    return {
      mode: this.fail.mode,
      indicator,
      ready: segmenterStatus?.ready ?? false,
      degraded: segmenterStatus?.degraded ?? false,
      detail: segmenterStatus?.detail ?? "",
      backend: this.compositor ? "webgl2" : "none",
      fps: this.fps,
      segmentMs: this.lastSegmentMs,
      compositeMs: this.lastCompositeMs,
      compositeTiming: this.compositeTiming,
      quality: this.quality.level,
      variantId: this.variant.id,
      segmenterId: this.segmenterName,
      recording: this.output.recording,
      message: this.message,
      matteView: this.matteView,
      features: { ...this.features },
    };
  }

  private emit(): void {
    const status = this.status();
    for (const listener of this.listeners) listener(status);
  }
}
