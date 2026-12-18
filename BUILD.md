# Virtual studio M0

`npm test` runs the unit tests. `npm run build` writes `dist/`. `node serve.mjs` in an export pack serves that `dist/` on `0.0.0.0:$PORT` and answers a single `Range: bytes=` request with `206 Partial Content`.

## Headless stepping

`?offline=1` segments every frame and times the temporal blend from the media clock.

To step a file input deterministically, dispatch `vs-step` and await `detail.ready`:

```js
const detail = { time: 1.25, ready: null };
window.dispatchEvent(new CustomEvent("vs-step", { detail }));
await detail.ready;
```

`ready` resolves only after:

1. `video.currentTime` has seeked and the decoded frame is available (`seeked`, then `requestVideoFrameCallback`, with a short fallback).
2. Segmentation has run on that bitmap.
3. The temporal blend has stepped by the media delta from the previous step (not wall-clock time, and not a history reset).
4. The composite has been drawn to the program canvas.

The subject is on that canvas when the matte has a person. A step does not drop the subject while the decoder catches up, and it does not hold the previous matte across the step.
