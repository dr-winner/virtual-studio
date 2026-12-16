export type SetVariant = {
  id: string;
  label: string;
  plateUrl: string;
  /** Toward the key light in UV space, x right, y down. */
  keyDir: [number, number];
  /** Where the shadow sits relative to the person, x right, y down. */
  shadowShift: [number, number];
  rimSrgb: [number, number, number];
  floorY: number;
  squash: number;
  targetHeight: number;
  targetBottom: number;
  /** Eye line in the plate, y down. */
  targetEyeY: number;
  /** Head height as a fraction of the frame. */
  targetHead: number;
  perspective: number;
  fovDeg: number;
  /** Opaque furniture drawn in front of the person. */
  foregroundUrl: string;
  /** Far edge of that furniture, y down. Arms meet the desk here. */
  deskEdge: number;
};

/**
 * One loft, three locked-off plates. Projection is recorded in CREDITS.md.
 * Evening is the window plate with a warmer, darker grade, not a second room.
 */
export const SETS: SetVariant[] = [
  {
    id: "loft-window",
    label: "Loft, window",
    plateUrl: "/sets/loft-window.jpg",
    keyDir: [0.42, -0.55],
    shadowShift: [-0.03, 0.055],
    rimSrgb: [0.9, 0.94, 1],
    floorY: 0.9,
    squash: 0.26,
    targetHeight: 0.9,
    targetBottom: 1.01,
    targetEyeY: 0.35,
    targetHead: 0.33,
    perspective: 0.045,
    fovDeg: 68,
    foregroundUrl: "/sets/loft-window-desk.png",
    deskEdge: 0.76,
  },
  {
    id: "loft-wall",
    label: "Loft, wall",
    plateUrl: "/sets/loft-wall.jpg",
    keyDir: [0.78, -0.28],
    shadowShift: [-0.045, 0.05],
    rimSrgb: [0.93, 0.94, 0.9],
    floorY: 0.9,
    squash: 0.26,
    targetHeight: 0.9,
    targetBottom: 1.01,
    targetEyeY: 0.35,
    targetHead: 0.33,
    perspective: 0.04,
    fovDeg: 64,
    foregroundUrl: "/sets/loft-wall-desk.png",
    deskEdge: 0.76,
  },
  {
    id: "loft-evening",
    label: "Loft, evening",
    plateUrl: "/sets/loft-evening.jpg",
    keyDir: [0.42, -0.55],
    shadowShift: [-0.03, 0.055],
    rimSrgb: [1, 0.78, 0.55],
    floorY: 0.9,
    squash: 0.26,
    targetHeight: 0.9,
    targetBottom: 1.01,
    targetEyeY: 0.35,
    targetHead: 0.33,
    perspective: 0.045,
    fovDeg: 68,
    foregroundUrl: "/sets/loft-evening-desk.png",
    deskEdge: 0.76,
  },
];

export function setById(id: string): SetVariant {
  return SETS.find((set) => set.id === id) ?? SETS[0]!;
}
