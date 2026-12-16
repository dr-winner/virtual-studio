/** Webcam distance. Close fills the frame; wide sits a little farther back. */
export type FramePreset = "close" | "medium" | "wide";

export type FrameSpec = {
  id: FramePreset;
  /** Head height as a fraction of the frame. */
  head: number;
  /** Shoulder width as a fraction of the frame. */
  shoulders: number;
  /** Eye line, y down. */
  eyeY: number;
  /**
   * Far edge of the desk, y down. The wood occupies only the band below this,
   * which is the bottom 10–18% of the frame.
   */
  deskFar: number;
};

export const FRAME_PRESETS: Record<FramePreset, FrameSpec> = {
  close: { id: "close", head: 0.3, shoulders: 0.58, eyeY: 0.3, deskFar: 0.82 },
  medium: { id: "medium", head: 0.26, shoulders: 0.52, eyeY: 0.33, deskFar: 0.86 },
  wide: { id: "wide", head: 0.22, shoulders: 0.46, eyeY: 0.36, deskFar: 0.9 },
};

export const DEFAULT_FRAME: FramePreset = "medium";

/** Chest-up webcam with the crop at the bottom of the frame and no desk. */
export const NO_DESK_FRAME: FrameSpec = {
  id: "medium",
  head: 0.26,
  shoulders: 0.52,
  eyeY: 0.38,
  deskFar: 1.02,
};

const PRESET_IDS = new Set<string>(["close", "medium", "wide"]);

export function framePreset(id: string | null | undefined): FramePreset {
  if (id && PRESET_IDS.has(id)) return id as FramePreset;
  return DEFAULT_FRAME;
}

/**
 * Horizon row for a camera pitched down (negative pitch looks down).
 * Vertical field comes from the horizontal field and a 16:9 frame.
 */
export function horizonY(pitchDeg: number, fovDeg: number, aspect = 16 / 9): number {
  const vHalf = Math.atan(Math.tan((fovDeg * Math.PI) / 180 / 2) / aspect);
  const lookDown = (-pitchDeg * Math.PI) / 180;
  const ndc = Math.tan(lookDown) / Math.tan(vHalf);
  return 0.5 - ndc * 0.5;
}

export type DeskBand = {
  /** Far edge, where the person meets the desk. */
  far: number;
  /** Near edge of the top, toward the camera. */
  near: number;
  /** Bottom of the front face. */
  face: number;
};

/** A thin top seen almost edge-on, then the front face down to the frame. */
export function deskBand(far: number): DeskBand {
  const near = Math.min(0.985, far + 0.032);
  const face = 1;
  return { far, near, face };
}

/**
 * Desk-space x. Constant along a ray through the vanishing point (0.5, horizon),
 * so the top's grain matches the plate's camera.
 */
export function deskPlaneX(screenX: number, screenY: number, horizon: number, vanishX = 0.5): number {
  const depth = screenY - horizon;
  if (depth < 1e-4) return 0;
  return (screenX - vanishX) / depth;
}

/** Screen x of a desk-space x at a given row. The inverse of deskPlaneX. */
export function screenXOnRay(worldX: number, screenY: number, horizon: number, vanishX = 0.5): number {
  return vanishX + worldX * (screenY - horizon);
}

/**
 * True when a run of columns is a light or dark band against both neighbours.
 * A pasted texture seam looks like this. Fine grain does not.
 */
export function hasVerticalSeam(columns: number[], minRun = 6, delta = 0.045): boolean {
  if (columns.length < minRun + 2) return false;
  const mean = columns.reduce((s, v) => s + v, 0) / columns.length;
  for (let i = 0; i + minRun <= columns.length; i++) {
    let inside = 0;
    for (let k = 0; k < minRun; k++) inside += columns[i + k] ?? 0;
    inside /= minRun;
    const left = columns[Math.max(0, i - 1)] ?? inside;
    const right = columns[Math.min(columns.length - 1, i + minRun)] ?? inside;
    const outside = (left + right) / 2;
    if (Math.abs(inside - outside) > delta && Math.abs(inside - mean) > delta * 0.5) return true;
  }
  return false;
}

/**
 * Soft contact darkening. `body` is a blurred matte, so the shade feathers
 * past the silhouette instead of cutting a rectangle.
 */
/** How much brighter or more saturated an edge band is than the interior. */
export function edgeHalo(
  edgeLuma: number,
  edgeSat: number,
  interiorLuma: number,
  interiorSat: number,
): { luma: number; sat: number } {
  return { luma: edgeLuma - interiorLuma, sat: edgeSat - interiorSat };
}

/** A light fringe or a coloured rim in the hair band. */
export function haloFlag(halo: { luma: number; sat: number }): boolean {
  return halo.luma > 0.12 || halo.sat > 0.15;
}

export function contactShade(body: number, along: number): number {
  const t = body <= 0.2 ? 0 : body >= 0.75 ? 1 : (body - 0.2) / 0.55;
  return t * Math.exp(-along * 2.4) * 0.22;
}

/** Procedural desk shade, 0–1, shared with the compositor. No tiled photo. */
export function deskShade(screenX: number, screenY: number, horizon: number, far: number, near: number): number {
  const worldX = deskPlaneX(screenX, screenY, horizon);
  const slow = 0.5 + 0.5 * Math.sin(worldX * 3.1 + 1.7);
  const grain = 0.5 + 0.5 * Math.sin(worldX * 28 + screenY * 12);
  const along = (screenY - far) / Math.max(near - far, 0.001);
  const falloff = 0.82 + 0.18 * Math.min(1, Math.max(0, along));
  return (0.7 + 0.35 * slow) * (0.94 + 0.06 * grain) * falloff;
}
