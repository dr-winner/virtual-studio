const D65 = [0.95047, 1, 1.08883] as const;
const MEAN_CLAMP = [12, 6, 8] as const;

/** Mix toward the plate. Tunable, and never past a half. */
export const TRANSFER_STRENGTH_MAX = 0.45;
/** Skin chroma after the guard, as a fraction of the original chroma. */
export const SKIN_CHROMA_MIN_RATIO = 0.72;
/** Largest hue change the guard allows on a skin pixel, in radians. */
export const SKIN_HUE_MAX_DRIFT = 0.4;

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

export function clampTransferStrength(strength: number): number {
  return clamp(strength, 0, TRANSFER_STRENGTH_MAX);
}

export function skinChroma(lab: Lab): number {
  return Math.hypot(lab[1], lab[2]);
}

export function skinHue(lab: Lab): number {
  return Math.atan2(lab[2], lab[1]);
}

export function isSkinLab(lab: Lab): boolean {
  if (lab[0] <= 8 || lab[0] >= 88) return false;
  // A dim face is still skin. The night grade must not be allowed to miss it.
  if (lab[0] < 28) return lab[1] > 2 && lab[2] > 3;
  return lab[1] > 4 && lab[2] > 6;
}

/** How far `after` moved from a skin sample. Hue is wrapped to −π..π. */
export function skinDrift(before: Lab, after: Lab): { chromaRatio: number; hueDrift: number } {
  const c0 = Math.max(skinChroma(before), 1e-3);
  const delta = skinHue(after) - skinHue(before);
  const hueDrift = Math.atan2(Math.sin(delta), Math.cos(delta));
  return { chromaRatio: skinChroma(after) / c0, hueDrift };
}

/**
 * Keep a skin pixel's lightness and chroma, and refuse a blue or grey face.
 * The composite shader uses the same floors.
 */
export function guardSkin(before: Lab, after: Lab): Lab {
  if (!isSkinLab(before)) return after;
  const out: Lab = [
    clamp(after[0], before[0] - 8, before[0] + 10),
    after[1],
    after[2],
  ];
  const c0 = skinChroma(before);
  const c1 = skinChroma(out);
  if (c0 > 1 && c1 < c0 * SKIN_CHROMA_MIN_RATIO) {
    const scale = (c0 * SKIN_CHROMA_MIN_RATIO) / Math.max(c1, 1e-3);
    out[1] *= scale;
    out[2] *= scale;
  }
  if (before[2] > 6) out[2] = Math.max(out[2], 4);
  if (before[1] > 4) out[1] = Math.max(out[1], 2);
  const drift = skinDrift(before, out).hueDrift;
  if (Math.abs(drift) > SKIN_HUE_MAX_DRIFT && c0 > 1) {
    const keep = SKIN_HUE_MAX_DRIFT / Math.abs(drift);
    out[1] = before[1] + (out[1] - before[1]) * keep;
    out[2] = before[2] + (out[2] - before[2]) * keep;
    if (before[2] > 6) out[2] = Math.max(out[2], 4);
    if (before[1] > 4) out[1] = Math.max(out[1], 2);
  }
  // Low-luminance skin: a cool plate pulls b (yellow) down and the face goes
  // muddy blue. Keep most of that yellow. The composite shader matches this.
  if (before[0] < 40 && before[2] > 2 && out[2] < before[2]) {
    const shade = clamp((40 - before[0]) / 28, 0, 1);
    const keep = 1 - shade * 0.8;
    out[2] = before[2] + (out[2] - before[2]) * keep;
  }
  if (before[0] < 32 && out[1] < before[1]) {
    const shade = clamp((32 - before[0]) / 24, 0, 1);
    const keep = 1 - shade * 0.55;
    out[1] = before[1] + (out[1] - before[1]) * keep;
  }
  return out;
}

/** Partial Reinhard move, then the skin guard. Strength is clamped to TRANSFER_STRENGTH_MAX. */
export function applyLab(lab: Lab, transfer: { scale: Lab; shift: Lab }, strength: number): Lab {
  const s = clampTransferStrength(strength);
  const moved: Lab = [
    lab[0] * transfer.scale[0] + transfer.shift[0],
    lab[1] * transfer.scale[1] + transfer.shift[1],
    lab[2] * transfer.scale[2] + transfer.shift[2],
  ];
  const mixed: Lab = [
    lab[0] + (moved[0] - lab[0]) * s,
    lab[1] + (moved[1] - lab[1]) * s,
    lab[2] + (moved[2] - lab[2]) * s,
  ];
  return isSkinLab(lab) ? guardSkin(lab, mixed) : mixed;
}
