import type { FrameSpec } from "./framing.ts";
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

/** Screen row of a source row after the camera-match scale. Y grows downward. */
export function screenY(sourceY: number, anchorY: number, scale: number, targetY: number): number {
  return (sourceY - anchorY) * scale + targetY;
}

/**
 * Where the desk texture is sampled for a screen row.
 * The wood runs from `woodTop` to the bottom of the foreground image, and is
 * stretched so that edge sits on `deskEdge` and the near side sits on the frame.
 * Rows above the desk sample nothing.
 */
export function deskSampleY(screenY: number, deskEdge: number, woodTop: number): number | null {
  if (screenY < deskEdge) return null;
  const span = Math.max(1 - deskEdge, 0.001);
  const t = Math.min(1, Math.max(0, (screenY - deskEdge) / span));
  return woodTop + (1 - woodTop) * t;
}

const HEAD_MIN = 0.2;
const HEAD_MAX = 0.32;

/**
 * Sit the person behind the desk. Head scale stays in a plausible band when it
 * can, and the crop's bottom edge is pushed to or below the desk line so a
 * hard cut is never left in the room.
 */
export function seatBehindDesk(
  cue: PortraitCue | null,
  bounds: Bounds | null,
  target: PlacementTarget & { deskEdge: number },
  enabled: boolean,
  frame: FrameSpec | null = null,
  sourceShoulders: number | null = null,
): Placement {
  if (!enabled) return { ...IDENTITY_PLACEMENT };
  const deskEdge = frame?.deskFar ?? target.deskEdge;
  const headTarget = frame?.head ?? target.targetHead;
  const eyeTarget = frame?.eyeY ?? target.targetEyeY;
  const hideY = deskEdge > 1 ? 0.99 : Math.min(0.992, deskEdge + 0.02);
  if (cue && cue.head > 0.04 && bounds && bounds.height > 0.05) {
    const sourceBottom = Math.min(0.999, bounds.y + bounds.height);
    const span = sourceBottom - cue.eyeY;
    let scale = headTarget / cue.head;
    if (frame && sourceShoulders && sourceShoulders > 0.08) {
      const byShoulder = frame.shoulders / sourceShoulders;
      const headIf = cue.head * byShoulder;
      scale = headIf >= 0.2 && headIf <= 0.34 ? byShoulder : clamp(byShoulder, 0.22 / cue.head, 0.32 / cue.head);
    }
    scale = clamp(scale, HEAD_MIN / cue.head, HEAD_MAX / cue.head);
    let targetY = eyeTarget;
    if (span > 0.03) {
      let bottom = screenY(sourceBottom, cue.eyeY, scale, targetY);
      if (bottom < hideY) {
        const lowestEyes = Math.min(deskEdge - 0.08, 0.55);
        const drop = Math.min(hideY - bottom, Math.max(0, lowestEyes - targetY));
        targetY += drop;
        bottom = screenY(sourceBottom, cue.eyeY, scale, targetY);
      }
      if (bottom < hideY) scale = (hideY - targetY) / span;
    }
    return {
      scale: clamp(scale, 0.28, 4.5),
      anchorX: cue.eyeX,
      anchorY: cue.eyeY,
      targetX: 0.5,
      targetY,
      perspective: target.perspective,
    };
  }
  if (!bounds || bounds.height < 0.05) return { ...IDENTITY_PLACEMENT };
  const sourceBottom = Math.min(0.999, bounds.y + bounds.height);
  return {
    scale: clamp(target.targetHeight / bounds.height, 0.45, 1.6),
    anchorX: bounds.x + bounds.width / 2,
    anchorY: sourceBottom,
    targetX: 0.5,
    targetY: Math.max(hideY, Math.min(0.995, target.targetBottom)),
    perspective: target.perspective,
  };
}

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
