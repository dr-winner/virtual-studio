import { FEATURE_CONTROLS, type RealismFeatures } from "../pipeline/features.ts";
import { LIGHT_CHOICES, type LightChoice } from "../pipeline/light.ts";
import { VirtualStudio, type FixtureId, type StudioStatus } from "../pipeline/pipeline.ts";
import { SEGMENTER_CHOICES, type SegmenterChoice } from "../pipeline/segmenter.ts";
import { FRAME_PRESETS, type FramePreset } from "../pipeline/framing.ts";
import { SETS } from "../pipeline/sets.ts";
import { DEVICE_REPORT_MS } from "../pipeline/device-report.ts";
import { deskDisabled, deskRequested, fileInputUrl, frameRequested, offlineRequested, segmenterRequested, setRequested } from "./file-input.ts";

export function mount(root: Element): void {
  root.innerHTML = `
    <section class="stage">
      <div class="monitor">
        <div class="monitor-bar">
          <h1 class="word">Virtual studio<span>Local composite</span></h1>
          <div class="tally" data-testid="tally" data-state="off"><i></i><span>Camera off</span></div>
        </div>
        <div class="frame">
          <canvas id="program" data-testid="program"></canvas>
          <div class="hud" data-testid="hud">
            <div data-testid="backend">WebGL2</div>
            <div data-testid="light">Day</div>
            <div><span data-testid="fps">0</span> fps · q<span data-testid="quality">2</span></div>
            <div>seg <span data-testid="segment-ms">0</span> ms</div>
            <div>comp <span data-testid="composite-ms">0</span> ms</div>
          </div>
          <div class="gate" data-testid="gate">
            <div class="gate-card">
              <strong>One person, one set.</strong>
              <p>The camera starts when you ask. Only the composite is shown, recorded, or offered as a stream.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
    <aside class="panel">
      <h2>Input</h2>
      <div class="actions">
        <button class="primary" type="button" data-testid="start-camera">Start camera</button>
        <button type="button" data-testid="stop" hidden>Stop</button>
      </div>
      <div class="actions">
        <button type="button" data-testid="fixture-desk">Test clip · desk</button>
        <button type="button" data-testid="fixture-call">Test clip · window</button>
      </div>
      <div class="actions">
        <button type="button" data-testid="device-report" disabled>Device report</button>
        <button type="button" data-testid="device-copy" hidden>Copy report</button>
      </div>
      <textarea class="report-text" data-testid="device-report-text" readonly hidden></textarea>
      <p class="status" data-testid="status"></p>
      <h2>Matte</h2>
      <div class="variants" data-testid="segmenters"></div>
      <h2>Set</h2>
      <div class="variants" data-testid="variants"></div>
      <h2>Frame</h2>
      <div class="variants" data-testid="frames"></div>
      <h2>Light</h2>
      <div class="variants" data-testid="lights"></div>
      <h2>Realism</h2>
      <div class="checks" data-testid="checks"></div>
      <label class="checks" style="display:flex;margin-top:8px">
        <input type="checkbox" data-testid="view-matte" /> Matte view
      </label>
      <h2>Blind test</h2>
      <div class="actions">
        <button type="button" data-testid="save-still" disabled>Save still</button>
        <button type="button" data-testid="record" disabled>Record clip</button>
      </div>
      <p class="fine">Stills, clips, and the device report stay on this page. Nothing is uploaded. Wasm, both matte models, and the plates are served from this page.</p>
    </aside>
  `;

  const canvas = root.querySelector("canvas");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing program canvas");
  const studio = new VirtualStudio(canvas);
  const tally = required(root, "[data-testid=tally]");
  const tallyText = tally.querySelector("span");
  const gate = required(root, "[data-testid=gate]");
  const status = required(root, "[data-testid=status]");
  const start = requiredButton(root, "[data-testid=start-camera]");
  const stop = requiredButton(root, "[data-testid=stop]");
  const desk = requiredButton(root, "[data-testid=fixture-desk]");
  const call = requiredButton(root, "[data-testid=fixture-call]");
  const still = requiredButton(root, "[data-testid=save-still]");
  const record = requiredButton(root, "[data-testid=record]");
  const deviceReport = requiredButton(root, "[data-testid=device-report]");
  const deviceCopy = requiredButton(root, "[data-testid=device-copy]");
  const deviceText = root.querySelector("[data-testid=device-report-text]");
  if (!(deviceText instanceof HTMLTextAreaElement)) throw new Error("Missing device report");
  let measuring = false;
  const matteNode = root.querySelector("[data-testid=view-matte]");
  if (!(matteNode instanceof HTMLInputElement)) throw new Error("Missing matte toggle");
  const matte: HTMLInputElement = matteNode;

  const segmenters = required(root, "[data-testid=segmenters]");
  for (const choice of SEGMENTER_CHOICES) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "segmenter";
    input.value = choice.id;
    input.checked = choice.id === "auto";
    input.dataset.testid = choice.testId;
    input.addEventListener("change", () => {
      void studio.setSegmenter(choice.id satisfies SegmenterChoice).catch((error: unknown) => {
        status.textContent = error instanceof Error ? error.message : "The matte model did not load.";
      });
    });
    label.append(input, document.createTextNode(choice.label));
    segmenters.append(label);
  }

  const lights = required(root, "[data-testid=lights]");
  for (const choice of LIGHT_CHOICES) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "light";
    input.value = choice.id;
    input.checked = choice.id === "auto";
    input.dataset.testid = `light-${choice.id}`;
    input.addEventListener("change", () => studio.setLight(choice.id satisfies LightChoice));
    label.append(input, document.createTextNode(choice.label));
    lights.append(label);
  }

  const variants = required(root, "[data-testid=variants]");
  for (const set of SETS) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "variant";
    input.value = set.id;
    input.checked = set.id === "loft-window";
    input.dataset.testid = `variant-${set.id}`;
    input.addEventListener("change", () => studio.setVariant(set.id));
    label.append(input, document.createTextNode(set.label));
    variants.append(label);
  }

  const frames = required(root, "[data-testid=frames]");
  for (const spec of Object.values(FRAME_PRESETS)) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "frame";
    input.value = spec.id;
    input.checked = spec.id === "medium";
    input.dataset.testid = `frame-${spec.id}`;
    input.addEventListener("change", () => studio.setFrame(spec.id satisfies FramePreset));
    label.append(input, document.createTextNode(spec.id));
    frames.append(label);
  }

  const checks = required(root, "[data-testid=checks]");
  for (const feature of FEATURE_CONTROLS) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = feature.key !== "furniture";
    input.dataset.testid = `feature-${feature.key}`;
    input.addEventListener("change", () => {
      const partial: Partial<RealismFeatures> = { [feature.key]: input.checked };
      studio.setFeatures(partial);
    });
    label.append(input, document.createTextNode(feature.label));
    checks.append(label);
  }

  const run = (task: () => Promise<void>) => {
    start.disabled = true;
    desk.disabled = true;
    call.disabled = true;
    void task().catch((error: unknown) => {
      status.textContent = error instanceof Error ? error.message : "Could not start.";
    });
  };

  start.addEventListener("click", () => run(() => studio.startCamera()));
  desk.addEventListener("click", () => run(() => studio.startFixture("desk" satisfies FixtureId)));
  call.addEventListener("click", () => run(() => studio.startFixture("call")));
  const requested = fileInputUrl(window.location.href);
  const rejectedInput = !requested && new URL(window.location.href).searchParams.has("input");
  const setId = setRequested(window.location.href);
  if (setId) {
    studio.setVariant(setId);
    const radio = root.querySelector<HTMLInputElement>(`[data-testid=variant-${setId}]`);
    if (radio) radio.checked = true;
  }
  if (offlineRequested(window.location.href)) studio.setOffline(true);
  if (deskRequested(window.location.href)) studio.setDesk(true);
  if (deskDisabled(window.location.href)) studio.setDesk(false);
  const frame = frameRequested(window.location.href);
  if (frame) studio.setFrame(frame);
  const segmenter = segmenterRequested(window.location.href);
  if (segmenter === "auto" || segmenter === "modnet" || segmenter === "mediapipe-selfie") {
    studio.preferSegmenter(segmenter);
  }
  if (requested) run(() => studio.startFile(requested));
  stop.addEventListener("click", () => studio.stop());
  matte.addEventListener("change", () => studio.setMatteView(matte.checked));
  still.addEventListener("click", () => {
    void studio.captureStill().then((blob) => {
      if (blob) download(blob, `virtual-studio-${stamp()}.png`);
    });
  });
  deviceReport.addEventListener("click", () => {
    if (measuring) return;
    measuring = true;
    deviceReport.disabled = true;
    deviceCopy.hidden = true;
    const started = performance.now();
    deviceReport.textContent = "Measuring… 20s";
    const timer = window.setInterval(() => {
      const left = Math.max(0, DEVICE_REPORT_MS - (performance.now() - started));
      deviceReport.textContent = `Measuring… ${Math.ceil(left / 1000)}s`;
    }, 200);
    void studio.measureDevice(navigator.userAgent).then(
      (text) => {
        window.clearInterval(timer);
        measuring = false;
        deviceReport.textContent = "Device report";
        deviceText.value = text;
        deviceText.hidden = false;
        deviceCopy.hidden = false;
        deviceCopy.textContent = "Copy report";
      },
      (error: unknown) => {
        window.clearInterval(timer);
        measuring = false;
        deviceReport.textContent = "Device report";
        status.textContent = error instanceof Error ? error.message : "The device report did not finish.";
      },
    );
  });
  deviceCopy.addEventListener("click", () => {
    const text = deviceText.value;
    const select = () => {
      deviceText.hidden = false;
      deviceText.focus();
      deviceText.select();
      deviceCopy.textContent = "Select the text and copy";
    };
    if (!navigator.clipboard?.writeText) {
      select();
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => {
        deviceCopy.textContent = "Copied";
      },
      () => select(),
    );
  });
  record.addEventListener("click", () => {
    if (record.dataset.recording === "1") {
      void studio.stopRecording().then((blob) => {
        if (blob) download(blob, `virtual-studio-${stamp()}.webm`);
      });
      return;
    }
    studio.startRecording();
  });

  studio.subscribe((next) => paint(next));
  void studio.preload();

  function paint(next: StudioStatus): void {
    const settled = next.mode === "live" || next.mode === "frozen";
    const live = settled || next.indicator === "camera" || next.indicator === "test" || next.indicator === "recording";
    tally.dataset.state = next.mode === "frozen" && next.indicator !== "recording" ? "hold" : next.indicator;
    if (tallyText) tallyText.textContent = tallyLabel(next);
    gate.hidden = live;
    start.hidden = live;
    desk.hidden = live;
    call.hidden = live;
    stop.hidden = !live;
    start.disabled = live;
    desk.disabled = live;
    call.disabled = live;
    still.disabled = !settled;
    record.disabled = !settled && !next.recording;
    if (!measuring) {
      deviceReport.disabled = !settled;
      deviceReport.textContent = "Device report";
    }
    record.dataset.recording = next.recording ? "1" : "0";
    record.textContent = next.recording ? "Stop clip" : "Record clip";
    status.textContent =
      rejectedInput && next.mode === "idle"
        ? "The input has to be a video on this same origin, for example ?input=/fixtures/mixkit-4834-desk.mp4"
        : next.message;
    const matteName = next.segmenterId === "modnet" ? "MODNet" : next.segmenterId === "mediapipe-selfie" ? "MediaPipe" : "matte";
    const mode = next.segmenterChoice === "auto" ? "Auto · " : "";
    const fell = next.fellBack ? " · fell back" : "";
    const cpu = next.degraded ? " · CPU matte" : "";
    text(root, "[data-testid=backend]", next.backend === "webgl2" ? `WebGL2 · ${mode}${matteName}${fell}${cpu}` : "no WebGL2");
    const backlit = next.backlit ? " · backlit" : "";
    text(root, "[data-testid=light]", `${next.lightChoice === "auto" ? `Light auto · ${lightLabel(next.lightId)}` : lightLabel(next.lightId)}${backlit}`);
    const pickedId = next.segmenterChoice === "mediapipe-selfie" ? "segmenter-mediapipe" : next.segmenterChoice === "modnet" ? "segmenter-modnet" : "segmenter-auto";
    const picked = root.querySelector(`[data-testid=${pickedId}]`);
    if (picked instanceof HTMLInputElement) picked.checked = true;
    const lightPick = root.querySelector(`[data-testid=light-${next.lightChoice}]`);
    if (lightPick instanceof HTMLInputElement) lightPick.checked = true;
    text(root, "[data-testid=fps]", next.fps.toFixed(0));
    text(root, "[data-testid=quality]", String(next.quality));
    text(root, "[data-testid=segment-ms]", next.segmentMs.toFixed(1));
    text(root, "[data-testid=composite-ms]", `${next.compositeMs.toFixed(1)}${next.compositeTiming === "gpu" ? " gpu" : ""}`);
    for (const feature of FEATURE_CONTROLS) {
      const box = root.querySelector(`[data-testid=feature-${feature.key}]`);
      if (box instanceof HTMLInputElement && box.checked !== next.features[feature.key]) {
        box.checked = next.features[feature.key];
      }
    }
    const guided = root.querySelector("[data-testid=feature-guided]");
    if (guided instanceof HTMLInputElement) {
      const modnet = next.segmenterId === "modnet";
      guided.disabled = modnet;
      guided.title = modnet ? "Guided upsample stays off for MODNet." : "";
      if (modnet) guided.checked = false;
    }
    matte.checked = next.matteView;
  }
}

function lightLabel(id: StudioStatus["lightId"]): string {
  if (id === "warm") return "Warm";
  if (id === "evening") return "Evening";
  return "Day";
}

function tallyLabel(status: StudioStatus): string {
  if (status.indicator === "recording") return "Recording";
  if (status.mode === "frozen") return status.indicator === "test" ? "Test input held" : "Camera on · held";
  if (status.indicator === "camera") return "Camera on";
  if (status.indicator === "test") return "Test input";
  if (status.mode === "starting") return "Starting";
  return "Camera off";
}

function required(root: ParentNode, selector: string): HTMLElement {
  const node = root.querySelector(selector);
  if (!(node instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
  return node;
}

function requiredButton(root: ParentNode, selector: string): HTMLButtonElement {
  const node = root.querySelector(selector);
  if (!(node instanceof HTMLButtonElement)) throw new Error(`Missing ${selector}`);
  return node;
}

function text(root: ParentNode, selector: string, value: string): void {
  const node = root.querySelector(selector);
  if (node) node.textContent = value;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
