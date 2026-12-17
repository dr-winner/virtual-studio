# Virtual studio (M0)

A browser page that composites one person into one photoreal plate. The camera, the matte, and the composite stay on the device. There is no backend, no upload, and no analytics.

```bash
npm install
npm run dev
```

The dev server listens on `0.0.0.0` and `$PORT` (or 5173). Open the page and click **Start camera** or a test clip. Capture starts on that click. While it is running, the tally reads **Camera on**, **Test input**, or **Recording**.

A same-origin video plays without a click when the page is opened with `?input=`. The path is resolved against this origin, and anything else is refused. `?input=/fixtures/mixkit-4834-desk.mp4` is the seated clip. `?input=/fixtures/mixkit-10457-call.mp4` is the backlit clip. Put another file under the site root and use its path the same way.

`?offline=1` segments every frame and runs the temporal blend on the video clock, so a slowed or retimed clip matches a live playback of the same frames. `?segmenter=mediapipe-selfie` or `?segmenter=modnet` pins the matte. Both use the same compositor as the page.

`npm test` runs the unit tests (fail-closed, Lab transfer, quality steps, placement, and a source scan that keeps the raw camera inside the pipeline). If the dev server is up and `puppeteer-core` can be imported, it also plays both stock clips and checks that the face and torso stay near alpha 1, that the window’s edges are not correlated with that interior, and that the sky above the head is not darkened.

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

Round 2 did not re-tune those timings. Software GL on this VM is not a useful speed signal. While shooting the stills, the HUD happened to read about 1.1–2.4 s for a MODNet frame and about 0.1–0.8 s for MediaPipe on the CPU delegate, with the composite still a few tens of milliseconds. Those are observations from the screenshot session, not a benchmark.

Round 3 on the same VM: Auto had no WebGPU adapter, so the HUD read **WebGL2 · Auto · MediaPipe** before any clip. Pinning MODNet for the stills read about 1.1–1.4 s per matte. MediaPipe on the CPU delegate read from about 80 ms to a little over a second on a cold frame, and a few hundred milliseconds once it was running. The idle plate’s window crop moved with the Light radios: Day about 121, 129, 154, Warm about 124, 125, 138, Evening about 97, 91, 91. On the seated clip Auto stayed on Day and did not mark the subject backlit. On the backlit clip the HUD read **Light auto · Day · backlit**. A specialist benchmark on 16 clips, against a biRefNet pseudo-ground-truth, on a 4-thread cloud CPU, is the speed number that matters for the choice: MODNet about 79 ms end to end, MediaPipe general about 19 ms. This VM is slower than that machine and is not the source of those two figures. The guided-filter edge-band numbers (MAD 105 without the filter, 140 with it on MODNet) and the temporal flicker cut (44–49%) are from that same specialist run.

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
| 1 | every 2nd | 3 | 1 | 1280×720 | 30 fps |
| 0 | every 3rd | 2 | 1 | 1280×720 | 24 fps |

The picture stays 1280×720 when the machine is slow. Dropping the resolution hid the edge this pass is trying to judge. The guided upsample is forced off whenever the active segmenter is MODNet. On MediaPipe it still follows the quality preset and the toggle.

Temporal smoothing stays on if the toggle is on. A resize clears the matte history.

### Segmenter contract

`PersonSegmenter` (`src/pipeline/segmenter.ts`): a frame in, a matte out, plus `ready` / `degraded`.

The matte is a GPU texture on the baseline path (`kind: "webgl-texture"`, uploaded into the compositor). `kind: "image-bitmap"` is the fallback. `kind: "gpu-texture"` is reserved for a later speed path and is not consumed by the M0 compositor.

The default Matte radio is **Auto**. Auto uses MODNet (`public/models/modnet.onnx`, Apache-2.0) only when the browser can create a WebGPU adapter and the matte’s median time stays at or under 42 ms. Otherwise it uses MediaPipe’s general 256² selfie segmenter, with the temporal blend left on. If WebGPU MODNet starts and then runs slower than that, Auto switches to MediaPipe and says so. It does not load the wasm MODNet path on its own: on 4 CPU threads that path is about 79 ms end to end, which does not hold a frame. The other two radios pin a model for an A/B. Pinning MODNet uses the wasm build when WebGPU is absent, so a still can still be forced. Pinning either model does not get overridden by the frame-time fallback.

MediaPipe (`@mediapipe/tasks-vision@1.4.0`, Apache-2.0) runs in VIDEO mode with confidence masks. The model is the general one. The landscape model is not shipped. Its GPU delegate is its own WebGL2 context. Load tries that delegate, then the CPU delegate if the graph fails to start. If live frames stay slower than about 70 ms, it times the CPU delegate on a 640×360 probe and keeps whichever is faster. On this VM the live GPU path was about a second per frame, so the HUD ends on **CPU matte** for MediaPipe. MODNet’s wasm build and its WebGPU build are both the pinned ONNX Runtime (`onnxruntime-web@1.31.1`, MIT) from `public/ort`. The WebGPU build is the `.jsep` wasm pair.

Each mask is copied out before it is closed. If the border is confident and the center is not, for several agreeing frames, the mask is inverted. A small disconnected blob (the plant in the desk clip) is dropped. The confidence values are frame-scoped and are not stored.

## Swapping in another segmenter

`createSegmenter` in `src/pipeline/segmenter.ts` is the only factory. A replacement implements `PersonSegmenter` and returns a `SegmentResult`:

- `matte` from `target.uploadConfidence(bytes, width, height)` on the WebGL path, or an `ImageBitmap` matte
- `confidence`, a `Float32Array` of person alpha in 0–1, discarded after the frame (the color grade samples it)
- `bounds` of the person, or null when the matte is empty
- `inferenceMs`

MODNet is bundled. On both test clips its matte keeps the hair and drops the real desk and laptop, which is why Auto prefers it when WebGPU holds a frame. MediaPipe is the CPU path and the other A/B radio. A third segmenter follows the same contract:

1. Use an MIT, Apache-2.0, or BSD model. Do not use Robust Video Matting, MatAnyone, or anything under a non-commercial or GPL/AGPL license.
2. Vendor the weights and any wasm into `public/`, pin them in `SHA256SUMS`, and load them from this origin. The CSP blocks a CDN.
3. Run the model per frame, turn its alpha into the byte matte, and return it through the same `SegmentResult`. Preprocess in the segmenter module. Leave the camera track inside `capture.ts`.
4. Register the id in `createSegmenter` and in `SEGMENTER_CHOICES`.

Both models are per frame. Stability is the compositor’s job. MediaPipe can run one joint bilateral upsample of the matte, guided by the camera’s luma. That pass makes MODNet’s edges worse (edge-band MAD 105 without it, 140 with it, on the specialist’s 16-clip set), so the MODNet path forces radius 0. While MODNet is the active model the Guided upsample checkbox is cleared and disabled; the stored MediaPipe setting comes back when that model is selected again. The edge-aware temporal blend stays on for every model: long time constant on flat regions, short one on moving edges. On MODNet, when the subject is darker than the room behind them, the edge time constant is 90 ms instead of 20 ms, which is the backlight shimmer case. A frame whose silhouette area jumps, or whose overlap with the last accepted matte collapses, is dropped and the previous matte is held. Three rejected frames that agree with each other become the new silhouette, so a real move is not frozen. A held frame is not a fail-closed miss.

WebGPU is not a second compositor. Safari’s WebGPU path is unreliable, MediaPipe’s GPU delegate is already WebGL2, and these fullscreen passes are small next to segmentation. MODNet uploads a byte matte into the same WebGL compositor. The `gpu-texture` matte variant is there for a runtime that already has a texture, without making WebGPU required.

## Realism passes

All of them are toggles, default on. The composite is linear-light, then a Lab grade, then back to sRGB. The plate is a locked-off photograph, not a live 3D scene.

- **Lab color transfer** toward the plate (Reinhard, clamped: L mean ±12, a ±6, b ±8, std ratio 0.72–1.35). Shader strength is at most 0.45. A skin guard keeps face lightness and chroma and refuses a blue or grey face. Warm and evening are small grades of the same plate. When the subject is backlit, exposure is lifted first (up to 2× linear) and the Lab target is the window colour rather than the beige walls, still inside that strength cap. The plate image is not added back onto the face.
- **Light wrap and rim.** Wrap screens a blurred plate onto the silhouette. Strength is capped at 0.08 and multiplied by the plate luminance behind that edge, so a bright wall cannot paint a white outline and a dark wall adds almost nothing. The rim is capped at 0.05 and adds nothing where the edge is already as bright as the plate. The look uses 0.06 and 0.06.
- **Defringe.** Pixels in the edge band, including opaque pixels a few steps from the silhouette, lose the source background’s colour. The replacement keeps the interior colour and cannot be brighter than that interior plus the capped wrap. Only the outermost feather takes the plate. It does not run across the solid face. MODNet feathers the edge and then forces the core to 1 once the raw alpha is past about 0.42, so the window cannot show through the cheeks. MediaPipe keeps the harder curve.
- **Set desk.** The desk is one span of Poly Haven’s CC0 photograph `wood_table_001`, desaturated toward a single white-balance sample of the plate, with a key-light gradient that runs the full width. The wood under the subject is the same colour as the wood beside them. A blurred matte darkens the contact, feathered sideways and down the face. When the matte’s hands hang below the elbows, those hands composite over the wood. The desk is off unless **Set desk** is checked or the page is opened with `?desk=1`. `?desk=0` frames a chest-up webcam with the crop at the bottom of the frame.
- **Contact shadow.** The alpha is squashed toward the floor line, offset away from the key, blurred, and multiplied into the plate. The shadow buffer is one framebuffer write plus an even number of blurs, so it is built on the opposite row and samples on the floor. A short darkening sits on the wood just under the wrists. The same toggle drives both.
- **Defocus and grain.** A 48×48 high-pass estimates which side is noisier. The plate is mixed toward its blur by a clamped amount (0.14–0.62). Grain is added to the cleaner side, and the amount is clamped. Webcams and these stock clips are already noisier than the plate, so grain is not poured onto the person by default.
- **Camera scale.** The eyes are placed on a line in the plate and the head is scaled to a bit under a third of the frame, from the width of the matte just under the crown, so the torso and the arms sit above the desk. A wide desk attached to the matte does not set the scale. If the head cannot be found, the fallback still fits the whole matte. Turning the toggle off snaps back to identity.
- **Light.** Each set has Day, Warm, and Evening. Those are one grade applied to the plate and the desk together. Auto picks the grade whose Lab is closest to the person, except a backlit subject stays on Day and is lifted toward the window. The Light radios can pin a grade.

Matte view shows the alpha in the program canvas. It is a diagnostic, and it is still the composite, not the camera.

## Test clips

No owner webcam was available. Both clips are under the [Mixkit Stock Video Free License](https://mixkit.co/license/#videoFree): commercial use is allowed, attribution is not required, and the files must not be resold as stock.

| file | clip | notes |
| --- | --- | --- |
| `public/fixtures/mixkit-4834-desk.mp4` | [Therapist in his office talking to the camera](https://mixkit.co/free-stock-video/therapist-in-his-office-talking-to-the-camera-4834/) (Mixkit 4834) | Seated, long hair, white coat, natural light. 1280×720, 30 fps. SHA256 `ef7a843d8122ef6c147eca5e8b6ca3be5c8f42bca1d06ed922c966c635a9f9ee` |
| `public/fixtures/mixkit-10457-call.mp4` | [Guy facing in the middle of a video call](https://mixkit.co/free-stock-video/guy-facing-in-the-middle-of-a-video-call-on-10457/) (Mixkit 10457) | Backlit by a window, different complexion. 24 fps. SHA256 `f1cb173bd7303335a4df5a307495d8c31189429bcfbe0a090678faa79345fa57` |

The two mp4s are not in this commit's tree, so a hosted pack can stay under 50 MB with the models and wasm included. They remain in the history at `0cc17b3`. Copy them back into `public/fixtures` for local test clips; that path is gitignored. The hosted page uses the camera.

Two clips is a narrow test. Hair against the bright window in 10457 is the harder edge.

## Plates

One loft, two locked-off seats, from the CC0 equirectangular `story_studio_01` by Grzegorz Wronkowski on Poly Haven. The camera looks down about 11° with a 64° horizontal field, so the window stays behind a desk. The desk is the CC0 model `WoodenTable_01`, rendered in Blender Cycles in that same HDRI from that same camera, with a transparent background. Day, Warm, and Evening are grades of that pair, not a second room. Credits and hashes are in [CREDITS.md](CREDITS.md).

## Would a stranger spot it

Yes. I would not call it a pass.

On the MODNet frames the person is opaque. The eroded face and torso sit at alpha 1.0 on both clips, and the horizontal detail inside that core correlates with the plate at about 0.01, so the window grid is not in the face. The sky just above the head matches the plate to within about one level. The dark patch that used to hang in the window was the floor shadow sampled upside down; it is gone. The seated woman’s forearms and hands rest on the wood, and the laptop from her original room is not on the desk. The backlit man’s arms are not in a rest pose, so the frame is tighter and the desk is a band along the bottom. His bright skin reads about 168, 148, 149. A pane beside him reads about 126, 137, 167. The face is in daylight and it is still warmer than the glass. Hair keeps a thin light contour.

MediaPipe’s outline is wider. On the seated clip the hands stay behind the desk; the forearms meet the wood and the source laptop does not. The same opacity and sky checks pass.

## Ranked gaps

1. **Backlight is lifted, and it is not the window’s light.** Auto keeps a backlit subject on the day grade, raises exposure, and grades the face toward the window’s colour. Bright skin on the settled MODNet frame reads about 168, 148, 149 against a pane at about 126, 137, 167. Pushing that further paints the face.
2. **Hair still has a contour.** On MODNet the edge carries the plate, and it is a few pixels wide. It does not grow flyaway strands. MediaPipe’s outline is much wider.
3. **The arm shadow is still a darkening of the desk** from the alpha just above the edge. The wood grain and the window reflection on it are the render. The contact is not a shadow of the forearm.
4. **There is no microphone.** The table reads as a desk you are sitting at. It does not yet read as a podcast set with a mic.
5. **A strip of floor shows between the desk and the radiator.** That is the room past the near edge of the table. It can read as the desk sitting forward of the wall, which is what the camera is doing.
6. **Defocus and grain are estimates** from a tiny high-pass, then clamped.
7. **The test set is two stock shots.** It does not stand in for glasses, motion blur, or a real webcam.
8. **A jumped silhouette is held, and a flash can still be one frame late.** The check compares a coarse mask to the last accepted one and keeps the previous matte. Three agreeing frames replace it. The settled stills in this pass did not show the white-blob frame from round 2.
9. **Frames are not labeled as a composite** (no C2PA or visible disclosure). That is a provenance gap, separate from the pixels.

## Layout

`src/pipeline` is plain TypeScript. The DOM lives in `src/ui/shell.ts`, `src/main.ts`, and the video element inside `capture.ts`. A later desktop shell can call the same pipeline with frames and a canvas.
