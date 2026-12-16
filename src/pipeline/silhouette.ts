const GRID = 40;
const ON = 0.45;

export type Silhouette = {
  bits: Uint8Array;
  area: number;
};

/** Coarse person/background mask. Used only to notice a frame that is not the same silhouette. */
export function silhouetteOf(mask: Float32Array, width: number, height: number): Silhouette {
  const bits = new Uint8Array(GRID * GRID);
  let area = 0;
  if (width < 2 || height < 2) return { bits, area };
  for (let y = 0; y < GRID; y++) {
    const my = Math.min(height - 1, Math.floor(((y + 0.5) / GRID) * height));
    for (let x = 0; x < GRID; x++) {
      const mx = Math.min(width - 1, Math.floor(((x + 0.5) / GRID) * width));
      const on = (mask[my * width + mx] ?? 0) > ON ? 1 : 0;
      bits[y * GRID + x] = on;
      area += on;
    }
  }
  return { bits, area };
}

export function silhouetteIou(a: Silhouette, b: Silhouette): number {
  let inter = 0;
  let union = 0;
  const n = Math.min(a.bits.length, b.bits.length);
  for (let i = 0; i < n; i++) {
    const x = a.bits[i] ?? 0;
    const y = b.bits[i] ?? 0;
    inter += x & y;
    union += x | y;
  }
  return union === 0 ? 1 : inter / union;
}

/**
 * Reject a frame whose silhouette jumps, and hold the previous matte.
 * Three rejected frames that agree with each other are accepted, so a real
 * move is not frozen on the old outline.
 */
export function reviewSilhouette(
  previous: Silhouette | null,
  next: Silhouette,
  streak: Silhouette[],
): { accept: boolean; streak: Silhouette[] } {
  if (!previous || previous.area < 12) return { accept: true, streak: [] };
  const ratio = next.area / previous.area;
  const iou = silhouetteIou(previous, next);
  const jumped = ratio > 1.45 || ratio < 0.68 || iou < 0.38;
  if (!jumped) return { accept: true, streak: [] };
  const nextStreak = [...streak, next].slice(-3);
  const stable =
    nextStreak.length >= 3 &&
    nextStreak.every((item, index) => index === 0 || silhouetteIou(nextStreak[index - 1]!, item) > 0.72);
  if (stable) return { accept: true, streak: [] };
  return { accept: false, streak: nextStreak };
}
