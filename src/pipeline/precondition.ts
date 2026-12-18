/** Frame mean below this is dim enough that the segmenter needs a lift. sRGB, 0–1. */
export const LOW_LUMA = 0.28;

/** sRGB Rec.709 luma of one pixel, 0–1. */
export function srgbLumaByte(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Mean sRGB luma of tightly packed RGBA bytes. */
export function meanSrgbLuma(data: ArrayLike<number>): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 2 < data.length; i += 4) {
    sum += srgbLumaByte(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
    n++;
  }
  return n ? sum / n : 1;
}

export function needsLumaLift(mean: number): boolean {
  return mean < LOW_LUMA;
}

/**
 * Gamma lift (pow 0.5) plus a gentle contrast stretch around mid grey.
 * Built once and reused. This is only for the segmenter canvas, never the
 * camera texture that gets composited.
 */
export function buildLiftLut(): Uint8Array {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    const g = Math.sqrt(v);
    const c = Math.min(1, Math.max(0, (g - 0.5) * 1.12 + 0.5));
    lut[i] = Math.round(c * 255);
  }
  return lut;
}

export function applyLiftLut(data: Uint8ClampedArray, lut: Uint8Array): void {
  for (let i = 0; i + 2 < data.length; i += 4) {
    data[i] = lut[data[i] ?? 0] ?? 0;
    data[i + 1] = lut[data[i + 1] ?? 0] ?? 0;
    data[i + 2] = lut[data[i + 2] ?? 0] ?? 0;
  }
}
