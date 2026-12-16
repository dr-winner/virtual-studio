import type { Bounds, PortraitCue } from "./mask.ts";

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

export type PlacementTarget = {
  targetEyeY: number;
  targetHead: number;
  targetHeight: number;
  targetBottom: number;
  perspective: number;
};

/**
 * Put the eyes on the plate's eye line and size the head to the set.
 * Without a head cue, fall back to fitting the whole matte, desk included.
 */
export function placementFor(
  cue: PortraitCue | null,
  bounds: Bounds | null,
  target: PlacementTarget,
  enabled: boolean,
): Placement {
  if (!enabled) return { ...IDENTITY_PLACEMENT };
  if (cue && cue.head > 0.04) {
    return {
      scale: clamp(target.targetHead / cue.head, 0.45, 2.2),
      anchorX: cue.eyeX,
      anchorY: cue.eyeY,
      targetX: 0.5,
      targetY: target.targetEyeY,
      perspective: target.perspective,
    };
  }
  if (!bounds || bounds.height < 0.05) return { ...IDENTITY_PLACEMENT };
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
