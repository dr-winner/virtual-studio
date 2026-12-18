# Credits and pins

Hashes for every vendored file are in `SHA256SUMS`. `npm install` runs `scripts/verify-pins.mjs`, which checks those hashes, checks that `public/wasm` still matches `node_modules/@mediapipe/tasks-vision/wasm`, and checks that `public/ort` still matches `onnxruntime-web@1.31.1`.

## Set

[story_studio_01](https://polyhaven.com/a/story_studio_01) by Grzegorz Wronkowski, [Poly Haven](https://polyhaven.com/), CC0. The plates are a rectilinear projection of the tonemapped equirectangular JPG (`https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/story_studio_01.jpg`), downloaded 2026-12-16. The equirectangular file is not in the repo. The camera looks down 11° with a 64° horizontal field. The wall plate yaws −28° from the window plate. Day, Warm, and Evening are grades applied in the compositor to the plate and the desk together. They are not extra files.

| plate | what it is |
| --- | --- |
| `public/sets/loft-window.jpg` | Window behind the desk. SHA256 `8b7c5508b64f1fc7a024584f453850d2880a8702283bdd57ceb26024a7923563` |
| `public/sets/loft-wall.jpg` | Same seat, yawed toward the side wall. SHA256 `e4c1781ec100daecf2e0311a5446feefd1c40ec6f1ce9fe9e01c6d82d7448111` |

The desk wood is [Wood Table 001](https://polyhaven.com/a/wood_table_001), photography by Dimitrios Savva and processing by Rico Cilliers, [Poly Haven](https://polyhaven.com/), CC0. File `public/sets/desk-wood.jpg` is the 1k diffuse JPG, downloaded 2026-12-16. The compositor samples one span of it across the frame, desaturates it toward the plate's white balance, and lays a continuous key-light gradient on top. The contact darkening is a blurred matte, not a hard rectangle.

The PNG desks below are the earlier Cycles renders of [WoodenTable_01](https://polyhaven.com/a/WoodenTable_01) from Poly Haven, CC0, lit by the 2k `story_studio_01` HDR in Blender 4.0 Cycles (96 samples, AgX, transparent film). They are not sampled at runtime. The blend and the HDR are not in the repo.

| layer | SHA256 |
| --- | --- |
| `public/sets/loft-window-desk.png` | `2cf7c82f0d6d0be20429cddcfc095895ffa91c9a662703b8ad655aa70cf4b926` |
| `public/sets/loft-wall-desk.png` | `b7b568d895b56a1d66516e24233cc0da28e1624506e8cdec546f90ee07a68c64` |

Key light, shadow offset, and rim color for each view are in `src/pipeline/sets.ts`. They are hand-set to the window, not estimated from the image.

Two more plates, same projection (64° horizontal, looking slightly down). The equirectangular files are not in the repo.

| plate | source |
| --- | --- |
| `public/sets/office-night.jpg` | [Unfinished Office Night](https://polyhaven.com/a/unfinished_office_night) by Sergej Majboroda, Poly Haven, CC0. Tonemapped JPG, yaw 12°, pitch −16°. Downloaded 2026-12-16. |
| `public/sets/white-studio.jpg` | [White Home Studio](https://polyhaven.com/a/white_home_studio) by Grzegorz Wronkowski, Poly Haven, CC0. Tonemapped JPG, yaw 18°, pitch −14°. Downloaded 2026-12-16. |
| `public/sets/hotel-room.jpg` | [Hotel Room](https://polyhaven.com/a/hotel_room) by Greg Zaal, Poly Haven, CC0. Tonemapped JPG, yaw −80°, pitch −16°, 64° horizontal. Downloaded 2026-12-18. |
| `public/sets/comfy-cafe.jpg` | [Comfy Cafe](https://polyhaven.com/a/comfy_cafe) by Sergej Majboroda, Poly Haven, CC0. Tonemapped JPG, yaw −20°, pitch −12°, 64° horizontal. Downloaded 2026-12-18. |
| `public/sets/play-room.jpg` | [Empty Play Room](https://polyhaven.com/a/empty_play_room), photography by Greg Zaal and processing by Jarod Guest, Poly Haven, CC0. Tonemapped JPG, yaw 160°, pitch −10°, 64° horizontal. Downloaded 2026-12-18. |

Their desks reuse the WoodenTable_01 wood, resampled so the far edge sits at 64% of the frame. The night desk is darkened. The studio desk is left brighter. No extra geometry was rendered.

| layer | what it is |
| --- | --- |
| `public/sets/office-night-desk.png` | Dim desk for the night office. |
| `public/sets/white-studio-desk.png` | Brighter desk for the white studio. |

## Test clips

[Mixkit Stock Video Free License](https://mixkit.co/license/#videoFree). Commercial use is allowed. Attribution is not required. The clips must not be resold as stock footage.

The mp4s are gitignored and are not in this commit's tree. They remain in the history at `0cc17b3`.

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

## MODNet

Portrait matting weights, Apache-2.0. File `public/models/modnet.onnx` (the fp32 ONNX, input `input`, output `output`). SHA256 `07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9`. This is the web-ready ONNX published with the [Xenova/modnet](https://huggingface.co/Xenova/modnet) card, itself a conversion of [ZHKKKe/MODNet](https://github.com/ZHKKKe/MODNet) (Apache-2.0). Preprocess: shortest edge 512, both sides a multiple of 32, `(pixel / 255 - 0.5) / 0.5`. The page loads it from this origin.

Runtime: `onnxruntime-web@1.31.1`, MIT. The wasm pair under `public/ort` is copied from that package:

| file | SHA256 |
| --- | --- |
| `ort-wasm-simd-threaded.wasm` | `4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d` |
| `ort-wasm-simd-threaded.mjs` | `30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3` |
| `ort-wasm-simd-threaded.jsep.wasm` | `5ab8361783822d02a57d1e97cf2514bceb451a628f2b29ae0d7b6e618201ff8f` |
| `ort-wasm-simd-threaded.jsep.mjs` | `7838b4b2e77d6f1a739cd0de800e7f18a089328b365e6af4d416a88a94fd7fd3` |

The `.jsep` pair is the WebGPU build of the same runtime. Auto loads it only when a WebGPU adapter exists. The wasm pair is the manual MODNet pin and the fallback inside the WebGPU session.
