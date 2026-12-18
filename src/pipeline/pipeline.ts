import { analyzePerson, analyzePlate, clampNoise, defocusFor } from "./analyze.ts";
import { CaptureSession } from "./capture.ts";
import { DEVICE_REPORT_MS, formatDeviceReport, type DeviceReportInput } from "./device-report.ts";
import { displayFor, initialFailState, noteDrop, noteFailure, noteGood, noteStart, noteUserStop, type FailState, type Mode } from "./fail-closed.ts";
import { LOOK, defaultFeatures, type RealismFeatures } from "./features.ts";
import { DEFAULT_FRAME, FRAME_PRESETS, NO_DESK_FRAME, framePreset, type FramePreset } from "./framing.ts";
import { labTransfer, lerpLab, type Lab, type LabStats } from "./lab.ts";
import { chooseLight, gradePlate, linearToLab, LIGHTS, type LightChoice, type LightId } from "./light.ts";
import { confidenceToBytes, handsForward, portraitCue, shoulderSpan, type Bounds, type PortraitCue } from "./mask.ts";
import { ProgramOutput } from "./output.ts";
import { IDENTITY_PLACEMENT, stepPlacement, type MatteHeightHold, type Placement } from "./placement.ts";
import { createPlateGate, decodePlateBitmap, requestPlate, type PlateGate } from "./plate-gate.ts";
import { initialQuality, qualitySettings, stepQuality, type QualityClock, type QualityLevel } from "./quality.ts";
import {
  createSegmenter,
  DEFAULT_SEGMENTER,
  shouldFallBack,
  webGpuAvailable,
  type PersonSegmenter,
  type SegmenterChoice,
  type SegmenterId,
} from "./segmenter.ts";
import { reviewSilhouette, silhouetteOf, type Silhouette } from "./silhouette.ts";
import { setById, SETS, type SetVariant } from "./sets.ts";
import { mediaStepSeconds, segmentEveryFor } from "./timing.ts";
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
  segmenterChoice: SegmenterChoice;
  fellBack: boolean;
  lightId: LightId;
  lightChoice: LightChoice;
  backlit: boolean;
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
  private segmenterChoice: SegmenterChoice = DEFAULT_SEGMENTER;
  private autoFellBack = false;
  private notice = "";
  private lightChoice: LightChoice = "auto";
  private activeLight: LightId = "day";
  private backlit = false;
  private grade: [number, number, number] = [1, 1, 1];
  private exposure = 1;
  /** 1 when the matte's hands hang below the elbows, so they draw over the desk. */
  private armReach = 0;
  private keyLift = 0.04;
  private skinMix = 0.35;
  private colorStrength = LOOK.colorStrength;
  private held: { bytes: Uint8Array; w: number; h: number; confidence: Float32Array; sil: Silhouette } | null = null;
  private streak: Silhouette[] = [];
  private readonly capture = new CaptureSession();
  private fail: FailState = initialFailState();
  private features = defaultFeatures();
  private variant: SetVariant = SETS[0]!;
  private frameId: FramePreset = DEFAULT_FRAME;
  private deskOn = false;
  private lastShoulders: number | null = null;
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
  private matteHeightHold: MatteHeightHold = { height: null };
  private readonly plateGate: PlateGate = createPlateGate();
  private labScale: Lab = [1, 1, 1];
  private labShift: Lab = [0, 0, 0];
  private plateStats = new Map<string, { lab: LabStats; noise: number; linearMean: [number, number, number]; keyLinear: [number, number, number] }>();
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
  private offline = false;
  private lastMediaTime: number | null = null;
  private historyGen = 0;
  private recordTimer = 0;
  /** How the active MODNet session was loaded. MediaPipe ignores this. */
  private segmenterRuntime: DeviceReportInput["runtime"] = "mediapipe";
  private report: {
    started: number;
    timer: number;
    userAgent: string;
    frameMs: number[];
    segmentMs: number[];
    compositeMs: number[];
    compositeGpu: number;
    compositeCpu: number;
    events: string[];
    primed: boolean;
    inputW: number;
    inputH: number;
    mode: Mode;
    degraded: boolean;
    resolve: (text: string) => void;
  } | null = null;
  private readyPromise: Promise<void> | null = null;
  private readonly listeners = new Set<(status: StudioStatus) => void>();
  private stepLock = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    segmenter?: PersonSegmenter,
  ) {
    this.output = new ProgramOutput(canvas);
    addEventListener("vs-step", this.onStepEvent);
    if (segmenter) {
      this.segmenter = segmenter;
      this.segmenters.set(segmenter.id, segmenter);
      if (segmenter.id === "modnet" || segmenter.id === "mediapipe-selfie") this.segmenterChoice = segmenter.id;
    }
  }

  /**
   * Offline contract. Dispatch `vs-step` with `{ time, ready }`. `ready` is a
   * promise that resolves after the selected set plate has been decoded and
   * uploaded, and the decoded frame at `time` has been segmented and drawn.
   * The temporal blend steps by the media delta, not wall time.
   */
  private readonly onStepEvent = (event: Event): void => {
    const detail = (event as CustomEvent<{ time?: number; ready?: Promise<void> }>).detail;
    if (!detail || typeof detail.time !== "number") return;
    detail.ready = this.step(detail.time);
  };

  async step(time: number): Promise<void> {
    await this.ensureReady();
    await this.plateGate.pending;
    this.stepLock = true;
    try {
      while (this.busy) await new Promise((resolve) => setTimeout(resolve, 10));
      await this.capture.seekFile(time);
      this.busy = true;
      try {
        await this.tick(performance.now());
      } finally {
        this.busy = false;
      }
    } finally {
      this.stepLock = false;
    }
  }

  async setSegmenter(choice: SegmenterChoice): Promise<void> {
    await this.ensureReady();
    if (this.segmenterChoice === choice && this.segmenter?.getStatus().ready && !(choice === "auto" && this.autoFellBack)) return;
    const previousChoice = this.segmenterChoice;
    const previous = this.segmenter;
    const previousNotice = this.notice;
    const previousFell = this.autoFellBack;
    this.message = "Loading the matte model…";
    this.emit();
    try {
      await this.engageChoice(choice);
      const label = choice === "modnet" ? "MODNet" : choice === "mediapipe-selfie" ? "MediaPipe" : "Auto";
      this.markReport(`segmenter set to ${label}`);
      this.message = this.notice;
    } catch (error) {
      this.segmenter = previous;
      this.segmenterChoice = previousChoice;
      this.notice = previousNotice;
      this.autoFellBack = previousFell;
      this.message = error instanceof Error ? error.message : "The matte model did not load.";
    }
    this.emit();
  }

  setLight(choice: LightChoice): void {
    this.lightChoice = choice;
    if (choice !== "auto") {
      this.activeLight = choice;
      this.grade = LIGHTS[choice].grade;
      this.compositor?.setGrade(this.grade);
      if (!this.running) this.compositor?.drawPlate();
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
    if (!this.compositor) return;
    this.queuePlate();
  }

  setFrame(id: string): void {
    this.frameId = framePreset(id);
    this.pushDeskFrame();
    this.emit();
  }

  /** The desk is opt-in. Off is a chest-up webcam with the crop at the frame bottom. */
  setDesk(on: boolean): void {
    this.deskOn = on;
    this.features = { ...this.features, furniture: on };
    this.pushDeskFrame();
    this.emit();
  }

  setFeatures(partial: Partial<RealismFeatures>): void {
    const cameraChanged = partial.camera !== undefined && partial.camera !== this.features.camera;
    this.features = { ...this.features, ...partial };
    if (partial.furniture !== undefined) {
      this.deskOn = partial.furniture;
      this.pushDeskFrame();
    }
    if (cameraChanged) this.resetHistory = true;
    this.emit();
  }

  setMatteView(on: boolean): void {
    this.matteView = on;
    this.emit();
  }

  /** Kit renders segment every frame and do not drop quality. Set this before start. */
  setOffline(on: boolean): void {
    this.offline = on;
  }

  /** Choose the matte before the first boot so a URL and a click share one path. */
  preferSegmenter(choice: SegmenterChoice): void {
    this.segmenterChoice = choice;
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

  /** Play a same-origin video URL. The caller has already checked the origin. */
  async startFile(url: string): Promise<void> {
    await this.begin(async () => {
      await this.capture.openFile(url);
    }, "Preparing the set…");
  }

  /**
   * Watch the running input for about 20 seconds and return a plain-text report.
   * The text stays in the page. This method does not fetch or upload.
   */
  measureDevice(userAgent: string, durationMs = DEVICE_REPORT_MS): Promise<string> {
    if (this.report) return Promise.reject(new Error("A device report is already running."));
    if (!this.running || (this.fail.mode !== "live" && this.fail.mode !== "frozen")) {
      return Promise.reject(new Error("Start the camera or a test clip, then run the device report."));
    }
    return new Promise((resolve) => {
      this.report = {
        started: performance.now(),
        timer: window.setTimeout(() => this.finishReport(), durationMs),
        userAgent,
        frameMs: [],
        segmentMs: [],
        compositeMs: [],
        compositeGpu: 0,
        compositeCpu: 0,
        events: [
          ...(this.autoFellBack ? ["0.0s Auto had already left MODNet for MediaPipe"] : []),
          ...(this.segmenter?.getStatus().degraded ? ["0.0s MediaPipe was already on the CPU delegate"] : []),
        ],
        primed: false,
        inputW: 0,
        inputH: 0,
        mode: this.fail.mode,
        degraded: this.segmenter?.getStatus().degraded ?? false,
        resolve,
      };
    });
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
    this.finishReport();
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
    this.finishReport();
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
    this.matteHeightHold = { height: null };
    this.lastMediaTime = null;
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

  private async loadSegmenter(name: SegmenterId, webgpu = false): Promise<PersonSegmenter> {
    const key = name === "modnet" ? (webgpu ? "modnet-webgpu" : "modnet-wasm") : name;
    const existing = this.segmenters.get(key);
    if (existing) {
      if (!existing.getStatus().ready) await existing.load();
      return existing;
    }
    const created = await createSegmenter(name, webgpu);
    await created.load();
    this.segmenters.set(key, created);
    return created;
  }

  private async engage(name: SegmenterId, webgpu = false): Promise<void> {
    const next = await this.loadSegmenter(name, webgpu);
    this.segmenter = next;
    this.segmenterRuntime = name === "modnet" ? (webgpu ? "webgpu" : "wasm") : "mediapipe";
    this.resetHistory = true;
    this.historyGen++;
    this.matteHeightHold = { height: null };
    this.lastCue = null;
    this.held = null;
    this.streak = [];
    this.askedRetune = false;
    this.segmentSamples = [];
  }

  private async engageChoice(choice: SegmenterChoice): Promise<void> {
    this.segmenterChoice = choice;
    this.autoFellBack = false;
    this.notice = "";
    if (choice === "mediapipe-selfie") {
      await this.engage("mediapipe-selfie");
      return;
    }
    if (choice === "modnet") {
      await this.engage("modnet", false);
      return;
    }
    if (await webGpuAvailable()) {
      try {
        await this.engage("modnet", true);
        return;
      } catch {
        await this.engage("mediapipe-selfie");
        this.autoFellBack = true;
        this.notice = "WebGPU MODNet did not start, so the matte is MediaPipe.";
        return;
      }
    }
    await this.engage("mediapipe-selfie");
  }

  private async boot(): Promise<void> {
    this.compositor = new WebGL2Compositor(this.canvas);
    this.quality = initialQuality(performance.now());
    const settings = qualitySettings(this.quality.level);
    this.compositor.resize(settings.drawWidth, settings.drawHeight);
    if (!this.segmenter) await this.engageChoice(this.segmenterChoice);
    else if (!this.segmenter.getStatus().ready) await this.segmenter.load();
    await this.loadWood();
    this.queuePlate();
    await this.plateGate.pending;
    this.compositor.setGrade(this.grade);
    this.compositor.drawPlate();
    this.emit();
  }

  private async loadWood(): Promise<void> {
    const response = await fetch("/sets/desk-wood.jpg");
    if (!response.ok) throw new Error("Could not load the desk wood");
    const bitmap = await createImageBitmap(await response.blob());
    this.compositor?.setWood(bitmap);
    bitmap.close();
  }

  private pushDeskFrame(): void {
    const spec = this.deskOn ? FRAME_PRESETS[this.frameId] : NO_DESK_FRAME;
    this.compositor?.setDeskFrame(this.variant, spec.deskFar > 1 ? 1.05 : spec.deskFar);
  }

  private queuePlate(): void {
    const variant = this.variant;
    const job = requestPlate(this.plateGate, variant.id, (token) => this.loadPlate(variant, token));
    void job.catch(() => undefined);
  }

  private async loadPlate(variant: SetVariant, token: number): Promise<void> {
    const response = await fetch(variant.plateUrl);
    if (!response.ok) throw new Error(`Could not load the set plate ${variant.id}`);
    const bitmap = await decodePlateBitmap(await response.blob());
    if (token !== this.plateGate.token || !this.compositor) {
      bitmap.close();
      return;
    }
    this.compositor.setPlate(bitmap);
    this.pushDeskFrame();
    const stats = analyzePlate(bitmap);
    if (stats.lab && stats.linearMean && stats.keyLinear) {
      this.plateStats.set(variant.id, {
        lab: stats.lab,
        noise: clampNoise(stats.noise),
        linearMean: stats.linearMean,
        keyLinear: stats.keyLinear,
      });
    }
    bitmap.close();
    if (this.running) this.resetHistory = true;
    else this.compositor.drawPlate();
    this.emit();
  }

  private kick(): void {
    if (this.raf) return;
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      if (!this.running || this.busy) return;
      const minDt = 1000 / qualitySettings(this.quality.level).targetFps;
      if (this.stepLock) return;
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
    const preset = qualitySettings(this.offline ? 2 : this.quality.level);
    const settings = { ...preset, segmentEvery: segmentEveryFor(this.offline, preset.segmentEvery) };
    if (compositor && settings.drawWidth) {
      compositor.resize(settings.drawWidth, settings.drawHeight);
    }
    const gen = this.historyGen;
    const bitmap = await this.capture.take();
    if (!bitmap) {
      if (!this.capture.isSeeking && now - this.lastBitmapAt > 700 && now - this.lastMissAt > 700) {
        this.lastMissAt = now;
        this.fail = noteDrop(this.fail, now);
        this.afterDrop();
      }
      return;
    }
    this.lastBitmapAt = now;
    const rawMs = Math.max(0, now - this.lastTick);
    const clock = this.capture.mediaClock();
    let dt = Math.min(0.25, Math.max(1 / 120, rawMs / 1000));
    if (clock) {
      dt = mediaStepSeconds(this.lastMediaTime, clock.time, clock.duration);
      if (!this.offline && this.lastMediaTime !== null && dt > 0.25) this.resetHistory = true;
      this.lastMediaTime = clock.time;
    }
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
        const sil = silhouetteOf(result.confidence, result.maskWidth, result.maskHeight);
        const review = this.offline
          ? { accept: true, streak: [] as typeof this.streak }
          : reviewSilhouette(this.held?.sil ?? null, sil, this.streak);
        this.streak = review.streak;
        let confidence = result.confidence;
        let maskW = result.maskWidth;
        let maskH = result.maskHeight;
        let bounds = result.bounds;
        if (!review.accept && this.held) {
          compositor.uploadConfidence(this.held.bytes, this.held.w, this.held.h);
          confidence = this.held.confidence;
          maskW = this.held.w;
          maskH = this.held.h;
          bounds = this.lastBounds;
        } else if (this.historyGen === gen) {
          this.held = {
            bytes: confidenceToBytes(result.confidence),
            w: result.maskWidth,
            h: result.maskHeight,
            confidence: result.confidence,
            sil,
          };
        }
        if (this.historyGen === gen) {
          this.lastBounds = bounds ?? this.lastBounds;
          this.lastCue = portraitCue(confidence, maskW, maskH) ?? this.lastCue;
          this.lastShoulders = this.lastCue ? shoulderSpan(confidence, maskW, maskH, this.lastCue) : this.lastShoulders;
          this.armReach = handsForward(confidence, maskW, maskH) ? 1 : 0;
        }
        this.updateGrade(bitmap, confidence, maskW, maskH);
      } catch {
        bitmap.close();
        this.fail = noteDrop(this.fail, now);
        this.afterDrop();
        return;
      }
    }
    const inputW = bitmap.width;
    const inputH = bitmap.height;
    const framed = this.features.camera;
    const hands = this.armReach > 0.5 && framed && this.deskOn;
    const spec = this.deskOn ? FRAME_PRESETS[this.frameId] : NO_DESK_FRAME;
    this.placement = stepPlacement(
      this.placement,
      this.matteHeightHold,
      framed ? this.lastCue : null,
      this.lastBounds,
      this.variant,
      framed,
      spec,
      this.lastShoulders,
      this.offline ? 1 : 0.22,
    );
    const deskEdge = spec.deskFar;
    const plate = this.plateStats.get(this.variant.id);
    let timing;
    try {
      timing = compositor.render({
        camera: bitmap,
        features: { ...this.features, furniture: this.features.furniture && this.deskOn },
        placement: this.placement,
        variant: this.variant,
        labScale: this.labScale,
        labShift: this.labShift,
        defocus: plate ? this.defocus : 0.22,
        grainFg: this.personNoise,
        grainPlate: plate?.noise ?? 0.012,
        radius: segmenter.id === "modnet" ? 0 : settings.bilateralRadius,
        shadowPasses: settings.shadowPasses,
        dt,
        showMatte: this.matteView,
        resetHistory: this.resetHistory,
        time: clock ? clock.time : now / 1000,
        softMatte: segmenter.id === "modnet",
        edgeTau: segmenter.id === "modnet" && this.backlit ? 0.09 : 0.02,
        grade: this.grade,
        exposure: this.exposure,
        keyLift: this.keyLift,
        skinMix: this.skinMix,
        colorStrength: this.colorStrength,
        fill: plate
          ? [
              plate.keyLinear[0] * this.grade[0],
              plate.keyLinear[1] * this.grade[1],
              plate.keyLinear[2] * this.grade[2],
            ]
          : [1, 1, 1],
        armReach: hands ? 1 : 0,
        deskEdge,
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
    const next = this.offline ? this.quality : stepQuality(this.quality, this.frameTimes, now);
    if (next.level !== this.quality.level) {
      this.markReport(`quality ${this.quality.level} -> ${next.level}`);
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
    if (this.segmenterChoice === "auto" && segmenter.id === "modnet" && !this.autoFellBack && shouldFallBack(this.segmentSamples.slice(2))) {
      this.autoFellBack = true;
      this.notice = "MODNet frame time was too high, so the matte fell back to MediaPipe.";
      await this.engage("mediapipe-selfie");
      this.autoFellBack = true;
      this.notice = "MODNet frame time was too high, so the matte fell back to MediaPipe.";
      this.markReport("Auto left MODNet for MediaPipe");
    }
    this.noteReportFrame(rawMs, shouldSegment, inferenceMs, timing.gpuMs !== null, inputW, inputH);
    this.fpsFrames++;
    if (now - this.fpsWindow > 500) {
      this.fps = (this.fpsFrames * 1000) / (now - this.fpsWindow);
      this.fpsFrames = 0;
      this.fpsWindow = now;
    }
    this.message = this.notice;
    this.emit();
  }

  private updateGrade(bitmap: ImageBitmap, mask: Float32Array, width: number, height: number): void {
    const sample = analyzePerson(bitmap, mask, width, height);
    if (sample.coverage < 0.08 || !sample.lab || !sample.linearMean) return;
    const plate = this.plateStats.get(this.variant.id);
    if (!plate) return;
    const pick = chooseLight(
      {
        subjectLuma: sample.luma,
        surroundLuma: sample.surroundLuma,
        personLab: sample.lab.mean,
        plateLinear: plate.linearMean,
        plateLab: plate.lab.mean,
      },
      this.lightChoice,
    );
    this.activeLight = pick.id;
    this.backlit = pick.backlit;
    this.grade = pick.grade;
    this.exposure = pick.exposure;
    this.keyLift = pick.keyLift;
    this.skinMix = pick.skinMix;
    this.colorStrength = pick.colorStrength;
    // A backlit face is matched to the window, not to the beige walls.
    const dst = pick.backlit
      ? { mean: linearToLab(plate.keyLinear), std: plate.lab.std, count: plate.lab.count }
      : plate.lab;
    const target = gradePlate(dst, plate.linearMean, pick.grade);
    const transfer = labTransfer(sample.lab, target, pick.meanClamp);
    this.labScale = lerpLab(this.labScale, transfer.scale, 0.12);
    this.labShift = lerpLab(this.labShift, transfer.shift, 0.12);
    this.personNoise = this.personNoise * 0.85 + clampNoise(sample.noise) * 0.15;
    this.defocus = this.defocus * 0.9 + defocusFor(plate.noise, this.personNoise) * 0.1;
  }

  private afterDrop(): void {
    const display = displayFor(this.fail.mode);
    if (display === "plate") this.compositor?.drawPlate();
    this.noteReportMode();
    if (this.fail.mode === "off") {
      this.running = false;
      this.capture.close();
      this.message = "The matte stopped arriving, so the camera was turned off. The raw picture was not shown.";
    } else if (this.fail.mode === "frozen") {
      this.message = "Holding the last good frame.";
    }
    this.emit();
  }

  private noteReportFrame(
    rawMs: number,
    segmented: boolean,
    segmentMs: number,
    compositeGpu: boolean,
    inputW: number,
    inputH: number,
  ): void {
    const report = this.report;
    if (!report) return;
    report.inputW = inputW;
    report.inputH = inputH;
    const degraded = this.segmenter?.getStatus().degraded ?? false;
    if (report.degraded !== degraded) {
      report.degraded = degraded;
      this.markReport(degraded ? "MediaPipe moved to the CPU delegate" : "MediaPipe moved to the GPU delegate");
    }
    this.noteReportMode();
    if (!report.primed) {
      report.primed = true;
      return;
    }
    if (rawMs > 0) report.frameMs.push(rawMs);
    if (segmented) report.segmentMs.push(segmentMs);
    report.compositeMs.push(this.lastCompositeMs);
    if (compositeGpu) report.compositeGpu += 1;
    else report.compositeCpu += 1;
  }

  private noteReportMode(): void {
    const report = this.report;
    if (!report || report.mode === this.fail.mode) return;
    report.mode = this.fail.mode;
    if (this.fail.mode === "frozen") this.markReport("held the last good frame");
    if (this.fail.mode === "off") this.markReport("matte stopped and the input was turned off");
  }

  private markReport(event: string): void {
    const report = this.report;
    if (!report) return;
    const sec = ((performance.now() - report.started) / 1000).toFixed(1);
    const line = `${sec}s ${event}`;
    if (report.events[report.events.length - 1] === line) return;
    report.events.push(line);
  }

  private finishReport(): void {
    const report = this.report;
    if (!report) return;
    this.report = null;
    window.clearTimeout(report.timer);
    const elapsed = (performance.now() - report.started) / 1000;
    const choice = this.segmenterChoice;
    void webGpuAvailable().then((webgpu) => {
      const text = formatDeviceReport({
        userAgent: report.userAgent,
        webgpu,
        choice: choice === "auto" || choice === "modnet" || choice === "mediapipe-selfie" ? choice : "auto",
        segmenterId: this.segmenter?.id ?? "",
        runtime: this.segmenterRuntime,
        degraded: this.segmenter?.getStatus().degraded ?? false,
        fellBack: this.autoFellBack,
        outputWidth: this.canvas.width,
        outputHeight: this.canvas.height,
        cssWidth: this.canvas.clientWidth,
        cssHeight: this.canvas.clientHeight,
        devicePixelRatio: window.devicePixelRatio || 1,
        inputWidth: report.inputW,
        inputHeight: report.inputH,
        quality: this.quality.level,
        durationSec: elapsed,
        frameMs: report.frameMs,
        segmentMs: report.segmentMs,
        compositeMs: report.compositeMs,
        compositeGpu: report.compositeGpu,
        compositeCpu: report.compositeCpu,
        events: report.events,
      });
      report.resolve(text);
    });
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
      segmenterId: this.segmenter?.id ?? "",
      segmenterChoice: this.segmenterChoice,
      fellBack: this.autoFellBack,
      lightId: this.activeLight,
      lightChoice: this.lightChoice,
      backlit: this.backlit,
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
