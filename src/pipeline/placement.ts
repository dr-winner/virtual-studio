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

/** A matte that starts this close to the source top is a flat camera cut. */
export const TOP_CUT = 0.02;

/**
 * Sit the person behind the desk. Head scale stays in a plausible band when it
 * can, and the crop's bottom edge is pushed to or below the desk line so a
 * hard cut is never left in the room.
 *
 * A source whose matte touches the top of the picture keeps scale at least 1
 * and pins that cut to y = 0, so the flat edge is the frame, not a line in
 * the room. With the desk off, the matte's bottom edge is y = 1. A chest-up
 * subject already under 65% of the frame is not shrunk, and a wide shot under
 * 50% is scaled up gently while the matte still fits.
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
  const hideY = deskEdge > 1 ? 1 : Math.min(0.992, deskEdge + 0.02);
  const chestUp = deskEdge > 1;
  if (bounds && bounds.height > 0.05) {
    const sourceTop = bounds.y;
    const sourceBottom = Math.min(0.999, bounds.y + bounds.height);
    const topCut = sourceTop <= TOP_CUT;
    const anchorY = cue && cue.head > 0.04 ? cue.eyeY : sourceTop + (sourceBottom - sourceTop) * 0.42;
    const anchorX = cue && cue.head > 0.04 ? cue.eyeX : bounds.x + bounds.width / 2;
    if (topCut || chestUp) {
      let scale: number;
      let targetY: number;
      const matteH = Math.max(0.05, sourceBottom - sourceTop);
      if (topCut) {
        const cover = chestUp ? 1 : Math.max(hideY, 0.9);
        scale = Math.max(1, cover / matteH);
        targetY = (anchorY - sourceTop) * scale;
      } else {
        scale = headTarget / Math.max(cue?.head ?? 0.2, 0.04);
        if (frame && sourceShoulders && sourceShoulders > 0.08 && cue && cue.head > 0.04) {
          const byShoulder = frame.shoulders / sourceShoulders;
          const headIf = cue.head * byShoulder;
          scale = headIf >= 0.2 && headIf <= 0.34 ? byShoulder : clamp(byShoulder, 0.22 / cue.head, 0.32 / cue.head);
        }
        if (cue && cue.head > 0.04) scale = clamp(scale, HEAD_MIN / cue.head, HEAD_MAX / cue.head);
        // desk=0. A small webcam subject stays at least life size. A wide shot
        // grows to about 1.5–1.75×, and never past the frame.
        if (matteH < 0.65) {
          scale = Math.max(scale, deskOffScaleFloor(matteH));
          const fit = 0.98 / matteH;
          scale = Math.min(scale, Math.max(1, fit));
        }
        // Feet that already sit on the source bottom stay on the frame bottom.
        targetY = 1 - (sourceBottom - anchorY) * scale;
      }
      return {
        scale: clamp(scale, topCut ? 1 : 0.28, 4.5),
        anchorX,
        anchorY,
        targetX: 0.5,
        targetY,
        perspective: target.perspective,
      };
    }
  }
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

/**
 * Minimum scale for a chest-up subject. Under 65% of the frame, do not shrink.
 * Under 50%, grow to about 1.5–1.75×, and stay inside the frame.
 * Returns 0 when this height does not need a floor.
 */
export function deskOffScaleFloor(matteHeight: number): number {
  if (!(matteHeight > 0) || !(matteHeight < 0.65)) return 0;
  let floor = 1;
  if (matteHeight < 0.5) {
    const t = clamp((0.5 - matteHeight) / 0.5, 0, 1);
    floor = 1.5 + 0.25 * t;
  }
  const fit = 0.98 / Math.max(matteHeight, 0.05);
  return Math.min(floor, Math.max(1, fit));
}

/**
 * Matte height for the scale floor. A shorter box is trusted quickly. A taller
 * box, the usual ghost or a jitter spike, barely moves the hold, so one wide
 * frame cannot cancel the floor.
 */
export function trackMatteHeight(held: number | null, measured: number): number {
  if (held === null || !Number.isFinite(held)) return measured;
  const gain = measured < held ? 0.65 : 0.08;
  return held + (measured - held) * gain;
}

/** Raise scale without letting the feet leave the bottom of the frame. */
export function raiseScaleKeepBottom(placement: Placement, minScale: number): Placement {
  if (!(minScale > 0) || placement.scale >= minScale - 1e-4) return placement;
  const span = placement.scale > 1e-4 ? (1 - placement.targetY) / placement.scale : 0;
  return { ...placement, scale: minScale, targetY: 1 - span * minScale };
}

export type MatteHeightHold = { height: number | null };

/**
 * One frame of placement. Smooth toward the raw seat, then apply the desk-off
 * floor to the smoothed scale using the held matte height, not this frame's
 * noisy box.
 */
export function stepPlacement(
  previous: Placement,
  hold: MatteHeightHold,
  cue: PortraitCue | null,
  bounds: Bounds | null,
  target: PlacementTarget & { deskEdge: number },
  enabled: boolean,
  frame: FrameSpec | null,
  sourceShoulders: number | null,
  mix: number,
): Placement {
  const deskOff = (frame?.deskFar ?? target.deskEdge) > 1;
  if (deskOff && bounds && bounds.height > 0.05) {
    const measured = Math.min(0.999, bounds.y + bounds.height) - bounds.y;
    hold.height = trackMatteHeight(hold.height, measured);
  }
  const raw = seatBehindDesk(cue, bounds, target, enabled, frame, sourceShoulders);
  const mixed = enabled ? lerpPlacement(previous, raw, mix) : raw;
  if (!deskOff || !enabled || hold.height === null) return mixed;
  return raiseScaleKeepBottom(mixed, deskOffScaleFloor(hold.height));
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
