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
  /** Camera pitch in degrees. Negative looks down, which lifts the horizon. */
  pitchDeg: number;
  /** Opaque furniture drawn in front of the person. */
  foregroundUrl: string;
  /** Far edge of the desk for the medium preset, y down. Bottom 10–18% of the frame. */
  deskEdge: number;
  /** Row in the foreground image where the wood starts, y down. */
  woodTop: number;
  /** Linear-ish sRGB of the desk wood before the key gradient. */
  wood: [number, number, number];
};

/**
 * One loft, two locked-off seats. The desk is a Cycles render of a CC0 table
 * in the same HDRI, from the same camera as the plate. Day, warm, and evening
 * are grades of that pair, chosen in the light control.
 */
export const SETS: SetVariant[] = [
  {
    id: "loft-window",
    label: "Loft, window",
    plateUrl: "/sets/loft-window.jpg",
    keyDir: [0.08, -0.72],
    shadowShift: [-0.02, 0.04],
    rimSrgb: [0.86, 0.91, 1],
    floorY: 0.92,
    squash: 0.22,
    targetHeight: 0.86,
    targetBottom: 0.98,
    targetEyeY: 0.33,
    targetHead: 0.26,
    perspective: 0.04,
    fovDeg: 64,
    pitchDeg: -11,
    foregroundUrl: "/sets/loft-window-desk.png",
    deskEdge: 0.86,
    woodTop: 0.811,
    wood: [0.42, 0.24, 0.11],
  },
  {
    id: "loft-wall",
    label: "Loft, wall",
    plateUrl: "/sets/loft-wall.jpg",
    keyDir: [0.62, -0.42],
    shadowShift: [-0.04, 0.04],
    rimSrgb: [0.9, 0.92, 0.96],
    floorY: 0.92,
    squash: 0.22,
    targetHeight: 0.86,
    targetBottom: 0.98,
    targetEyeY: 0.33,
    targetHead: 0.26,
    perspective: 0.038,
    fovDeg: 64,
    pitchDeg: -11,
    foregroundUrl: "/sets/loft-wall-desk.png",
    deskEdge: 0.86,
    woodTop: 0.811,
    wood: [0.4, 0.23, 0.11],
  },
  {
    id: "office-night",
    label: "Office, night",
    plateUrl: "/sets/office-night.jpg",
    keyDir: [0.48, -0.42],
    shadowShift: [0.03, 0.03],
    rimSrgb: [0.72, 0.8, 0.95],
    floorY: 0.9,
    squash: 0.22,
    targetHeight: 0.78,
    targetBottom: 0.98,
    targetEyeY: 0.33,
    targetHead: 0.26,
    perspective: 0.036,
    fovDeg: 64,
    pitchDeg: -16,
    foregroundUrl: "/sets/office-night-desk.png",
    deskEdge: 0.86,
    woodTop: 0.64,
    wood: [0.22, 0.12, 0.06],
  },
  {
    id: "white-studio",
    label: "White studio",
    plateUrl: "/sets/white-studio.jpg",
    keyDir: [0.62, -0.48],
    shadowShift: [-0.02, 0.03],
    rimSrgb: [0.96, 0.97, 1],
    floorY: 0.9,
    squash: 0.2,
    targetHeight: 0.78,
    targetBottom: 0.98,
    targetEyeY: 0.33,
    targetHead: 0.26,
    perspective: 0.034,
    fovDeg: 64,
    pitchDeg: -14,
    foregroundUrl: "/sets/white-studio-desk.png",
    deskEdge: 0.86,
    woodTop: 0.64,
    wood: [0.48, 0.3, 0.16],
  },
  {
    id: "hotel-room",
    label: "Hotel room",
    plateUrl: "/sets/hotel-room.jpg",
    keyDir: [-0.55, -0.35],
    shadowShift: [0.03, 0.03],
    rimSrgb: [1, 0.94, 0.84],
    floorY: 0.9,
    squash: 0.22,
    targetHeight: 0.78,
    targetBottom: 0.98,
    targetEyeY: 0.33,
    targetHead: 0.26,
    perspective: 0.034,
    fovDeg: 64,
    pitchDeg: -16,
    foregroundUrl: "/sets/hotel-room.jpg",
    deskEdge: 0.86,
    woodTop: 0.64,
    wood: [0.28, 0.18, 0.1],
  },
  {
    id: "comfy-cafe",
    label: "Cafe",
    plateUrl: "/sets/comfy-cafe.jpg",
    keyDir: [-0.2, -0.55],
    shadowShift: [0.02, 0.03],
    rimSrgb: [1, 0.92, 0.78],
    floorY: 0.9,
    squash: 0.22,
    targetHeight: 0.78,
    targetBottom: 0.98,
    targetEyeY: 0.33,
    targetHead: 0.26,
    perspective: 0.036,
    fovDeg: 64,
    pitchDeg: -12,
    foregroundUrl: "/sets/comfy-cafe.jpg",
    deskEdge: 0.86,
    woodTop: 0.64,
    wood: [0.36, 0.22, 0.12],
  },
  {
    id: "play-room",
    label: "Play room",
    plateUrl: "/sets/play-room.jpg",
    keyDir: [0.35, -0.45],
    shadowShift: [-0.02, 0.03],
    rimSrgb: [0.96, 0.95, 0.9],
    floorY: 0.9,
    squash: 0.22,
    targetHeight: 0.78,
    targetBottom: 0.98,
    targetEyeY: 0.33,
    targetHead: 0.26,
    perspective: 0.034,
    fovDeg: 64,
    pitchDeg: -10,
    foregroundUrl: "/sets/play-room.jpg",
    deskEdge: 0.86,
    woodTop: 0.64,
    wood: [0.4, 0.28, 0.16],
  },
];

export function setById(id: string): SetVariant {
  return SETS.find((set) => set.id === id) ?? SETS[0]!;
}
