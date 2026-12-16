import { labStats, rgb8ToLab, srgbChannelToLinear, type LabStats } from "./lab.ts";

export type FrameStats = {
  lab: LabStats | null;
  /** High-pass std of linear luma. Detail and noise together, so callers clamp it. */
  noise: number;
  coverage: number;
};

const SIZE = 48;

function highpassStd(luma: Float32Array, count: number): number {
  if (count < 8) return 0;
  let sum = 0;
  let n = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 1; x < SIZE; x++) {
      const i = y * SIZE + x;
      const a = luma[i];
      const b = luma[i - 1];
      if (a === undefined || b === undefined || a < 0 || b < 0) continue;
      const d = a - b;
      sum += d * d;
      n++;
    }
  }
  return n ? Math.sqrt(sum / n) : 0;
}

function read(
  bitmap: ImageBitmap,
  mask: Float32Array | null,
  maskW: number,
  maskH: number,
): FrameStats {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { lab: null, noise: 0, coverage: 0 };
  ctx.drawImage(bitmap, 0, 0, SIZE, SIZE);
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const samples: [number, number, number][] = [];
  const luma = new Float32Array(SIZE * SIZE);
  luma.fill(-1);
  let covered = 0;
  let seen = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const p = (y * SIZE + x) * 4;
      const r = data[p] ?? 0;
      const g = data[p + 1] ?? 0;
      const b = data[p + 2] ?? 0;
      let keep = true;
      if (mask && maskW > 0 && maskH > 0) {
        const mx = Math.min(maskW - 1, Math.floor(((x + 0.5) / SIZE) * maskW));
        const my = Math.min(maskH - 1, Math.floor(((y + 0.5) / SIZE) * maskH));
        keep = (mask[my * maskW + mx] ?? 0) > 0.65;
      }
      seen++;
      if (!keep) continue;
      covered++;
      samples.push(rgb8ToLab(r, g, b));
      luma[y * SIZE + x] =
        0.2126 * srgbChannelToLinear(r / 255) +
        0.7152 * srgbChannelToLinear(g / 255) +
        0.0722 * srgbChannelToLinear(b / 255);
    }
  }
  return {
    lab: labStats(samples),
    noise: highpassStd(luma, covered),
    coverage: seen ? covered / seen : 0,
  };
}

/** Foreground stats. The mask is the frame-scoped confidence from the segmenter. */
export function analyzePerson(bitmap: ImageBitmap, mask: Float32Array, maskW: number, maskH: number): FrameStats {
  return read(bitmap, mask, maskW, maskH);
}

export function analyzePlate(bitmap: ImageBitmap): FrameStats {
  return read(bitmap, null, 0, 0);
}

export function clampNoise(noise: number): number {
  return Math.min(0.055, Math.max(0, noise));
}

export function defocusFor(plateNoise: number, personNoise: number): number {
  const gap = personNoise - plateNoise;
  return Math.min(0.62, Math.max(0.14, 0.2 + gap * 5.5));
}
