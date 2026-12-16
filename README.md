# Virtual studio (M0)

A browser page that composites one person into one photoreal plate. The camera, the matte, and the composite stay on the device. There is no backend, no upload, and no analytics.

```bash
npm install
npm run dev
```

The dev server listens on `0.0.0.0` and `$PORT` (or 5173). Open the page and click **Start camera** or a test clip. Capture starts on that click. While it is running, the tally reads **Camera on**, **Test input**, or **Recording**.

`npm test` runs the unit tests (fail-closed, Lab transfer, quality steps, placement, and a source scan that keeps the raw camera inside the pipeline).

## What was measured

There is no webcam on this machine, and no footage from the owner. The numbers below are from headless Chrome on this VM (software WebGL, SwiftShader) playing the Mixkit desk clip. They are not a laptop GPU, a phone, or Safari.

The HUD’s **seg** time is wall clock around `segmentForVideo`. On this software GL that includes waiting for the previous composite to finish, so segmentation and composite are not independent stages. **comp** is a GPU timestamp (`EXT_disjoint_timer_query_webgl2`) when that extension exists, which it did here; the HUD suffixes it with `gpu`. Otherwise it is CPU submit time.

One 20-second run, realism passes on, after the plate and the model had loaded:

| moment | quality | delegate | fps | seg ms | comp ms |
| --- | --- | --- | --- | --- | --- |
| first seconds | 2 (1280×720, every frame) | GPU | 1 | 1095–1142 | 80–81 |
| after the live retune | 1 | CPU | 1 | ~1320 (swap stall) | 96 |
| settled | 0 (854×480, every 3rd frame) | CPU | 2–4 | 99–742, often ~420 | 35–40 |

The frame-time adapter stepped 2 → 1 → 0 because the median frame was well above 42 ms. It did not step back up. The 24 fps budget at level 0 was not met. A single later sample with every realism pass turned off, still at level 0 on the CPU delegate, read 8 fps, 84 ms segmentation, 31 ms composite.

Also checked in that browser session: the document contained no `<video>` element, resource-timing entries stayed on this origin, a `fetch` to another origin was rejected, and the top-left pixel of the program canvas matched the plate (the center did not). Save still and Record clip both produced a file from `canvas.toBlob` / `MediaRecorder` on `canvas.captureStream()`.

Not measured: a real webcam, Safari, a discrete GPU, battery, or thermal state. The browser cannot read thermals; the adapter uses frame time only.

## Architecture

The program output is one canvas. Self-view, stills, and clips all come from that canvas. `canvas.captureStream()` is created in `src/pipeline/output.ts` and nowhere else.

```text
click
  → CaptureSession            getUserMedia or a file, latest frame only
  → PersonSegmenter           frame in, matte out (WebGL texture or ImageBitmap)
  → WebGL2 compositor         guided upsample, temporal blend, realism passes
  → canvas                    the only picture anyone can record
```

`src/pipeline/capture.ts` is the only module that calls `getUserMedia` or creates a video element. That element is never inserted into the document and never returned. `src/net-guard.ts` is imported first and refuses any fetch, XHR, or `sendBeacon` that leaves this origin. The page CSP does the same (`connect-src 'self'`). MediaPipe’s task bundle would otherwise post usage counters to a Google log host; the post is counters, and it is still analytics, so it is blocked. A failed log does not stop the matte.

Wasm (`public/wasm`, copied from `@mediapipe/tasks-vision@1.4.0`) and the selfie model (`public/models/selfie_segmenter.tflite`) are served by this page. `scripts/verify-pins.mjs` checks `SHA256SUMS` on install and checks that `public/wasm` still matches the npm package.

### Fail closed

`src/pipeline/fail-closed.ts` is the only policy for a missing matte. The display is the plate, a held composite, or a live composite. It is never the camera.

- Before the first good frame, 8 missed mattes turn the camera off and show the plate. The camera is not opened if the model failed to load.
- After a good frame, 8 misses hold the last composite. If misses continue for 1.5 s, the tracks are stopped and the plate is shown.
- An empty matte (no person) is a success. A quality-skipped frame is not a miss.

### Quality

`src/pipeline/quality.ts` watches the median of recent frame times. It steps down when the median is above 42 ms and up when it is below 26 ms, with 1.6 s of hysteresis.

| level | segment | guided radius | shadow blurs | size | budget |
| --- | --- | --- | --- | --- | --- |
| 2 | every frame | 4 matte pixels | 2 | 1280×720 | 30 fps |
| 1 | every 2nd | 2 | 1 | 960×540 | 30 fps |
| 0 | every 3rd | 2 | 1 | 854×480 | 24 fps |

Temporal smoothing stays on if the toggle is on. A resize clears the matte history.

### Segmenter contract

`PersonSegmenter` (`src/pipeline/segmenter.ts`): a frame in, a matte out, plus `ready` / `degraded`.

The matte is a GPU texture on the baseline path (`kind: "webgl-texture"`, uploaded into the compositor). `kind: "image-bitmap"` is the fallback. `kind: "gpu-texture"` is reserved for a later speed path and is not consumed by the M0 compositor.

The baseline is MediaPipe’s general 256² selfie segmenter (`@mediapipe/tasks-vision@1.4.0`, Apache-2.0), running in VIDEO mode with confidence masks. The GPU delegate is MediaPipe’s own WebGL2 context. Load tries that delegate, then the CPU delegate if the graph fails to start. If live frames stay slower than about 70 ms, it times the CPU delegate on a 640×360 probe and keeps whichever is faster. On this VM the live GPU path was about a second per frame, so the HUD ended on **CPU matte**.

Each mask is copied out before it is closed. If the border is confident and the center is not, for several agreeing frames, the mask is inverted. A small disconnected blob (the plant in the desk clip) is dropped. The confidence values are frame-scoped and are not stored.

## Swapping in another segmenter

`createSegmenter` in `src/pipeline/segmenter.ts` is the only factory. A replacement implements `PersonSegmenter` and returns a `SegmentResult`:

- `matte` from `target.uploadConfidence(bytes, width, height)` on the WebGL path, or an `ImageBitmap` matte
- `confidence`, a `Float32Array` of person alpha in 0–1, discarded after the frame (the color grade samples it)
- `bounds` of the person, or null when the matte is empty
- `inferenceMs`

MODNet is the intended swap for a true alpha matte. It is not bundled. To add it:

1. Use an Apache-2.0 MODNet ONNX (the Xenova/modnet export is one) and `onnxruntime-web` (MIT). Do not use Robust Video Matting, MatAnyone, or anything under a non-commercial or GPL/AGPL license.
2. Vendor the onnx file and the ORT wasm into `public/`, pin them in `SHA256SUMS`, and load them from this origin. The CSP blocks a CDN.
3. Run the model per frame, turn its alpha into the byte matte, and return it through the same `SegmentResult`. Preprocess in the segmenter module. Leave the camera track inside `capture.ts`.
4. Register the id in `createSegmenter`.

Both models are per frame. Stability is the compositor’s job: a joint bilateral upsample of the matte, guided by the camera’s luma, then an edge-aware temporal blend (long time constant on flat regions, short one on moving edges). That is one bilateral pass in matte-pixel steps, not a multi-pass He guided filter. Radius 0 in the shader is the bilinear fallback used when the guided toggle is off.

WebGPU is not a second compositor. Safari’s WebGPU path is unreliable, MediaPipe’s GPU delegate is already WebGL2, and these fullscreen passes are small next to segmentation. A later MODNet runtime can still upload a byte matte into the WebGL compositor. The `gpu-texture` matte variant is there for a runtime that already has a texture, without making WebGPU required.

## Realism passes

All of them are toggles, default on. The composite is linear-light, then a Lab grade, then back to sRGB. The plate is a locked-off photograph, not a live 3D scene.

- **Lab color transfer** toward the plate (Reinhard, clamped: L mean ±18, a/b ±8, std ratio 0.72–1.35). Shader strength is 0.52. Skin-like Lab pixels get 0.35× that. Stats are six numbers plus a noise estimate, smoothed over time, not a face template. The foreground is intentionally graded less than a full match.
- **Light wrap and rim.** Wrap screens a blurred plate onto the silhouette. A rim tint follows the set’s key direction. Strengths are 0.34 and 0.22 so a bright window does not paint a second outline.
- **Defringe.** Partial-alpha pixels take color from opaque pixels inward along the matte gradient. The upsample fixes the matte shape; this replaces RGB that still belongs to the old room.
- **Contact shadow.** The alpha is squashed toward the floor line, offset away from the key, blurred, and multiplied into the plate, with a tighter darkening just outside the body. One toggle gates both.
- **Defocus and grain.** A 48×48 high-pass estimates which side is noisier. The plate is mixed toward its blur by a clamped amount (0.14–0.62). Grain is added to the cleaner side, and the amount is clamped. Webcams and these stock clips are already noisier than the plate, so grain is not poured onto the person by default.
- **Camera scale.** The person is anchored at the bottom center of the matte and eased toward a target height, with a little perspective. Turning the toggle off snaps back to identity. The plates are around 64–68° so a webcam-sized person sits in the room.

Matte view shows the alpha in the program canvas. It is a diagnostic, and it is still the composite, not the camera.

## Test clips

No owner webcam was available. Both clips are under the [Mixkit Stock Video Free License](https://mixkit.co/license/#videoFree): commercial use is allowed, attribution is not required, and the files must not be resold as stock.

| file | clip | notes |
| --- | --- | --- |
| `public/fixtures/mixkit-4834-desk.mp4` | [Therapist in his office talking to the camera](https://mixkit.co/free-stock-video/therapist-in-his-office-talking-to-the-camera-4834/) (Mixkit 4834) | Seated, long hair, white coat, natural light. 1280×720, 30 fps. SHA256 `ef7a843d8122ef6c147eca5e8b6ca3be5c8f42bca1d06ed922c966c635a9f9ee` |
| `public/fixtures/mixkit-10457-call.mp4` | [Guy facing in the middle of a video call](https://mixkit.co/free-stock-video/guy-facing-in-the-middle-of-a-video-call-on-10457/) (Mixkit 10457) | Backlit by a window, different complexion. 24 fps. SHA256 `f1cb173bd7303335a4df5a307495d8c31189429bcfbe0a090678faa79345fa57` |

Two clips is a narrow test. Hair against the bright window in 10457 is the harder edge.

## Plates

One loft, three locked-off views, from the CC0 equirectangular `story_studio_01` by Grzegorz Wronkowski on Poly Haven. Credits, the projection, and the evening grade are in [CREDITS.md](CREDITS.md). The living-room HDRIs with foreground furniture were rejected: a chair in front of the person cannot be occluded without depth.

## Ranked gaps

1. **The matte is not a true alpha matte.** Hair and shoulders still carry a light fringe, and the backlit clip spills the original room into the silhouette. MODNet (above) is the swap that addresses this. Guided upsample and defringe only move a per-frame mask.
2. **Connected foreground stays.** The desk, laptop, and hands are one component, so they come into the loft. A disconnected plant is removed. Nothing in the set can occlude the person.
3. **Relight is a grade plus a rim**, using a hand-placed key direction. It does not recover lighting from the plate.
4. **The contact shadow is a blurred, squashed alpha.** On the seated desk shot the matte runs to the bottom of the frame, so there is almost no floor left for it to land on.
5. **Defocus and grain are estimates** from a tiny high-pass, then clamped. They are not a lens match.
6. **Clothing biases the Lab stats.** The white coat pulls the grade. Skin protection and the mean clamps keep the face from being repainted, and they also keep the match partial on purpose.
7. **Motion is only a screen-space blend.** Fast movement smears, and the segmenter does not remember the previous silhouette beyond that blend.
8. **The test set is two stock shots.** It does not stand in for glasses, motion blur, or a real webcam.
9. **Frames are not labeled as a composite** (no C2PA or visible disclosure). That is a provenance gap for a later milestone, separate from the pixels.

## Layout

`src/pipeline` is plain TypeScript. The DOM lives in `src/ui/shell.ts`, `src/main.ts`, and the video element inside `capture.ts`. A later desktop shell can call the same pipeline with frames and a canvas.
