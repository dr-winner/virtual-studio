# Credits and pins

Hashes for every vendored file are in `SHA256SUMS`. `npm install` runs `scripts/verify-pins.mjs`, which checks those hashes and checks that `public/wasm` still matches `node_modules/@mediapipe/tasks-vision/wasm`.

## Set

[story_studio_01](https://polyhaven.com/a/story_studio_01) by Grzegorz Wronkowski, [Poly Haven](https://polyhaven.com/), CC0. The source used for the plates is the tonemapped equirectangular JPG from the Poly Haven files API (`https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/story_studio_01.jpg`), downloaded 2026-12-16. The equirectangular file is not in the repo. The three rectilinear JPEGs are.

| plate | what it is |
| --- | --- |
| `public/sets/loft-window.jpg` | View toward the window, about 68° horizontal, slight upward tilt. SHA256 `7821e219a86d6d854adea8ba3b8c04a7cf218e357dce6a772c94b360477df160` |
| `public/sets/loft-wall.jpg` | Same room, yawed toward the side wall, about 64° horizontal. SHA256 `d8e326187989763eb078712848283cbc4b16394538e3651215d9627800bc12b6` |
| `public/sets/loft-evening.jpg` | The window view, darker and warmer (exposure pulled down, red lifted, blue dropped). SHA256 `f64c0776c35786686094b0901cfb368d7eed1b02683294860482acd5c8f09826` |

Key light, shadow offset, and rim color for each view are in `src/pipeline/sets.ts`. They are hand-set to the window, not estimated from the image.

## Test clips

[Mixkit Stock Video Free License](https://mixkit.co/license/#videoFree). Commercial use is allowed. Attribution is not required. The clips must not be resold as stock footage.

- Mixkit 4834, [Therapist in his office talking to the camera](https://mixkit.co/free-stock-video/therapist-in-his-office-talking-to-the-camera-4834/). File `public/fixtures/mixkit-4834-desk.mp4`. SHA256 `ef7a843d8122ef6c147eca5e8b6ca3be5c8f42bca1d06ed922c966c635a9f9ee`.
- Mixkit 10457, [Guy facing in the middle of a video call](https://mixkit.co/free-stock-video/guy-facing-in-the-middle-of-a-video-call-on-10457/). File `public/fixtures/mixkit-10457-call.mp4`. SHA256 `f1cb173bd7303335a4df5a307495d8c31189429bcfbe0a090678faa79345fa57`.

## Segmentation runtime

`@mediapipe/tasks-vision@1.4.0`, Apache-2.0. The four wasm files under `public/wasm` are copied from that package and pinned:

| file | SHA256 |
| --- | --- |
| `vision_wasm_internal.js` | `6923fb81cd329cc178bf6431810b075a5318ed82d4727ed0c14b99b4657159bb` |
| `vision_wasm_internal.wasm` | `f576c8eb51efd419e700b13c5802cfb9df1d150e1ada442a73eb1194bb2683e3` |
| `vision_wasm_module_internal.js` | `046d9379701c7dfe637daa64abfa9a7202b5600ce1ea59a8fed86a57bb7a35e7` |
| `vision_wasm_module_internal.wasm` | `14066d89e6339d0a5957754adb33f95e2e8b68a1276183d77dc7125e360cf48f` |

Model: MediaPipe selfie segmenter, general 256×256, float16. Embedded id `selfiesegmentation_mlkit_256x256_2021_01_19_v1215`. File `public/models/selfie_segmenter.tflite`. SHA256 `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`. Downloaded 2026-12-16 from `https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`. The pin is the committed file and the hash, not that `latest` URL. The page never fetches the model or the wasm from Google at runtime.
