import { labStats, rgb8ToLab, srgbChannelToLinear, type LabStats } from "./lab.ts";

export type FrameStats = {
  lab: LabStats | null;
  /** High-pass std of linear luma. Detail and noise together, so callers clamp it. */
  noise: number;
  coverage: number;
  /** Mean linear luma of the kept samples. */
  luma: number;
  /** Mean linear luma of samples outside the mask. Zero when the whole frame is kept. */
  surroundLuma: number;
  /** Mean linear RGB of the kept samples. */
  linearMean: [number, number, number] | null;
  /** Linear RGB of the brightest kept samples. On a plate this is the window. */
  keyLinear: [number, number, number] | null;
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
  if (!ctx) return { lab: null, noise: 0, coverage: 0, luma: 0, surroundLuma: 0, linearMean: null, keyLinear: null };
  ctx.drawImage(bitmap, 0, 0, SIZE, SIZE);
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const samples: [number, number, number][] = [];
  const luma = new Float32Array(SIZE * SIZE);
  luma.fill(-1);
  let covered = 0;
  let seen = 0;
  let lumaSum = 0;
  let surroundSum = 0;
  let surroundN = 0;
  const linearSum: [number, number, number] = [0, 0, 0];
  const keptLinear: { y: number; rgb: [number, number, number] }[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const p = (y * SIZE + x) * 4;
      const r = data[p] ?? 0;
      const g = data[p + 1] ?? 0;
      const b = data[p + 2] ?? 0;
      const linR = srgbChannelToLinear(r / 255);
      const linG = srgbChannelToLinear(g / 255);
      const linB = srgbChannelToLinear(b / 255);
      const yLin = 0.2126 * linR + 0.7152 * linG + 0.0722 * linB;
      let keep = true;
      if (mask && maskW > 0 && maskH > 0) {
        const mx = Math.min(maskW - 1, Math.floor(((x + 0.5) / SIZE) * maskW));
        const my = Math.min(maskH - 1, Math.floor(((y + 0.5) / SIZE) * maskH));
        keep = (mask[my * maskW + mx] ?? 0) > 0.65;
      }
      seen++;
      if (!keep) {
        surroundSum += yLin;
        surroundN++;
        continue;
      }
      covered++;
      samples.push(rgb8ToLab(r, g, b));
      luma[y * SIZE + x] = yLin;
      lumaSum += yLin;
      linearSum[0] += linR;
      linearSum[1] += linG;
      linearSum[2] += linB;
      keptLinear.push({ y: yLin, rgb: [linR, linG, linB] });
    }
  }
  return {
    lab: labStats(samples),
    noise: highpassStd(luma, covered),
    coverage: seen ? covered / seen : 0,
    luma: covered ? lumaSum / covered : 0,
    surroundLuma: surroundN ? surroundSum / surroundN : 0,
    linearMean: covered
      ? [linearSum[0] / covered, linearSum[1] / covered, linearSum[2] / covered]
      : null,
    keyLinear: keyColor(keptLinear),
  };
}

/** Mean linear colour of the brightest slice. A plate's bright slice is the window. */
function keyColor(samples: { y: number; rgb: [number, number, number] }[]): [number, number, number] | null {
  if (samples.length < 8) return null;
  const ranked = samples.slice().sort((a, b) => b.y - a.y);
  const n = Math.max(8, Math.round(ranked.length * 0.12));
  const acc: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const rgb = ranked[i]!.rgb;
    acc[0] += rgb[0];
    acc[1] += rgb[1];
    acc[2] += rgb[2];
  }
  return [acc[0] / n, acc[1] / n, acc[2] / n];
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
  return Math.min(0.26, Math.max(0.05, 0.08 + gap * 2.2));
}
