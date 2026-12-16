import type { Bounds } from "./mask.ts";

export type Placement = {
  scale: number;
  anchorX: number;
  anchorY: number;
  targetX: number;
  targetY: number;
  perspective: number;
};

export const IDENTITY_PLACEMENT: Placement = {
  scale: 1,
  anchorX: 0.5,
  anchorY: 0.5,
  targetX: 0.5,
  targetY: 0.5,
  perspective: 0,
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Fit the matte bounds into the plate like a seated webcam shot.
 * Anchor is the bottom-center of the person; target is where that point sits.
 */
export function placementFor(
  bounds: Bounds | null,
  target: { targetHeight: number; targetBottom: number; perspective: number },
  enabled: boolean,
): Placement {
  if (!enabled || !bounds || bounds.height < 0.05) return { ...IDENTITY_PLACEMENT };
  return {
    scale: clamp(target.targetHeight / bounds.height, 0.75, 1.9),
    anchorX: bounds.x + bounds.width / 2,
    anchorY: bounds.y + bounds.height,
    targetX: 0.5,
    targetY: target.targetBottom,
    perspective: target.perspective,
  };
}

export function lerpPlacement(a: Placement, b: Placement, t: number): Placement {
  const mix = (x: number, y: number) => x + (y - x) * t;
  return {
    scale: mix(a.scale, b.scale),
    anchorX: mix(a.anchorX, b.anchorX),
    anchorY: mix(a.anchorY, b.anchorY),
    targetX: mix(a.targetX, b.targetX),
    targetY: mix(a.targetY, b.targetY),
    perspective: mix(a.perspective, b.perspective),
  };
}
