const D65 = [0.95047, 1, 1.08883] as const;
const MEAN_CLAMP = [18, 8, 8] as const;

export type Lab = [number, number, number];

export type LabStats = {
  mean: Lab;
  std: Lab;
  count: number;
};

export function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fLab(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787037 * t + 16 / 116;
}

/** sRGB bytes to CIE Lab (D65). Matches the composite shader constants. */
export function rgb8ToLab(r: number, g: number, b: number): Lab {
  const R = srgbChannelToLinear(r / 255);
  const G = srgbChannelToLinear(g / 255);
  const B = srgbChannelToLinear(b / 255);
  const X = 0.4124564 * R + 0.3575761 * G + 0.1804375 * B;
  const Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const Z = 0.0193339 * R + 0.119192 * G + 0.9503041 * B;
  const fx = fLab(X / D65[0]);
  const fy = fLab(Y / D65[1]);
  const fz = fLab(Z / D65[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labStats(samples: Lab[]): LabStats | null {
  if (samples.length < 8) return null;
  const mean: Lab = [0, 0, 0];
  for (const s of samples) {
    mean[0] += s[0];
    mean[1] += s[1];
    mean[2] += s[2];
  }
  mean[0] /= samples.length;
  mean[1] /= samples.length;
  mean[2] /= samples.length;
  const variance: Lab = [0, 0, 0];
  for (const s of samples) {
    variance[0] += (s[0] - mean[0]) ** 2;
    variance[1] += (s[1] - mean[1]) ** 2;
    variance[2] += (s[2] - mean[2]) ** 2;
  }
  return {
    mean,
    std: [
      Math.sqrt(variance[0] / samples.length),
      Math.sqrt(variance[1] / samples.length),
      Math.sqrt(variance[2] / samples.length),
    ],
    count: samples.length,
  };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Reinhard mean/std transfer, then clamped so skin is not dragged all the way
 * to the plate. The shader applies a further mix, weaker on skin-like Lab.
 */
export function labTransfer(
  src: LabStats,
  dst: LabStats,
  meanClamp: readonly [number, number, number] = MEAN_CLAMP,
): { scale: Lab; shift: Lab } {
  const scale: Lab = [1, 1, 1];
  const shift: Lab = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const ratio = clamp(dst.std[i] / Math.max(src.std[i], 1e-3), 0.72, 1.35);
    const delta = clamp(dst.mean[i] - src.mean[i], -(meanClamp[i] ?? MEAN_CLAMP[i]), meanClamp[i] ?? MEAN_CLAMP[i]);
    const targetMean = src.mean[i] + delta;
    scale[i] = ratio;
    shift[i] = targetMean - src.mean[i] * ratio;
  }
  return { scale, shift };
}

export const IDENTITY_TRANSFER = {
  scale: [1, 1, 1] as Lab,
  shift: [0, 0, 0] as Lab,
};

export function lerpLab(a: Lab, b: Lab, t: number): Lab {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
