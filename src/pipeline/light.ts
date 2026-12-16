import { clampTransferStrength, rgb8ToLab, type Lab, type LabStats } from "./lab.ts";

export type LightId = "day" | "warm" | "evening";

export type LightChoice = "auto" | LightId;

/** Linear multipliers on the plate and the desk, so both stay in the same light. */
export const LIGHTS: Record<LightId, { label: string; grade: [number, number, number] }> = {
  day: { label: "Day", grade: [1, 1, 1] },
  warm: { label: "Warm", grade: [1.03, 0.985, 0.94] },
  evening: { label: "Evening", grade: [0.88, 0.8, 0.72] },
};

export const LIGHT_CHOICES: { id: LightChoice; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "day", label: "Day" },
  { id: "warm", label: "Warm" },
  { id: "evening", label: "Evening" },
];

export type LightSample = {
  subjectLuma: number;
  surroundLuma: number;
  personLab: Lab;
  plateLinear: [number, number, number];
  /** Mean Lab of the plate, so the window does not dominate the way a linear mean does. */
  plateLab: Lab;
};

export type LightPick = {
  id: LightId;
  /** Subject is darker than the bright room behind them. */
  backlit: boolean;
  grade: [number, number, number];
  /** Linear exposure applied to the person before the Lab match. */
  exposure: number;
  /** Extra light from the window direction, 0–1. */
  keyLift: number;
  /** How much of the Lab match reaches skin-like pixels. 1 is full. */
  skinMix: number;
  colorStrength: number;
  /** Per-channel clamp on the Lab mean move. */
  meanClamp: [number, number, number];
};

const DAY_STRENGTH = clampTransferStrength(0.42);
const DAY_SKIN = 0.55;
const MEAN_MOVE: [number, number, number] = [12, 6, 8];

function linearToSrgbByte(c: number): number {
  const x = Math.min(1, Math.max(0, c));
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, s)) * 255);
}

/** Lab of a linear RGB colour, using the same sRGB path as the plate stats. */
export function linearToLab(rgb: [number, number, number]): Lab {
  return rgb8ToLab(linearToSrgbByte(rgb[0]), linearToSrgbByte(rgb[1]), linearToSrgbByte(rgb[2]));
}

export function gradePlate(stats: LabStats, linearMean: [number, number, number], grade: [number, number, number]): LabStats {
  const base = linearToLab(linearMean);
  const graded = linearToLab([
    linearMean[0] * grade[0],
    linearMean[1] * grade[1],
    linearMean[2] * grade[2],
  ]);
  return {
    mean: [
      stats.mean[0] + (graded[0] - base[0]),
      stats.mean[1] + (graded[1] - base[1]),
      stats.mean[2] + (graded[2] - base[2]),
    ],
    std: stats.std,
    count: stats.count,
  };
}

function isBacklit(sample: LightSample): boolean {
  const plateY = plateLuma(sample.plateLinear);
  const darkerThanRoom = sample.surroundLuma > 0.16 && sample.subjectLuma < sample.surroundLuma * 0.72;
  const darkerThanPlate = sample.subjectLuma < 0.2 && plateY > sample.subjectLuma * 1.7;
  return sample.subjectLuma < 0.36 && (darkerThanRoom || darkerThanPlate);
}

function closestLight(sample: LightSample): LightId {
  let best: LightId = "day";
  let bestScore = Number.POSITIVE_INFINITY;
  const stats = { mean: sample.plateLab, std: [1, 1, 1] as Lab, count: 1 };
  for (const id of ["day", "warm", "evening"] as const) {
    // A bright plate is not an evening scene. The evening grade is only a dim option.
    if (id === "evening" && plateLuma(sample.plateLinear) > 0.34) continue;
    const graded = gradePlate(stats, sample.plateLinear, LIGHTS[id].grade);
    const dL = (graded.mean[0] - sample.personLab[0]) / 20;
    const db = (graded.mean[2] - sample.personLab[2]) / 8;
    const score = dL * dL + db * db;
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

/**
 * Pick a lighting variant and the residual grade for the person.
 * A backlit subject stays on the bright variant: hiding them in the evening grade
 * is the failure this is meant to avoid. Exposure lifts them, then Lab finishes
 * the white balance, and a window key lights the facing side.
 */
export function chooseLight(sample: LightSample, choice: LightChoice): LightPick {
  const backlit = isBacklit(sample);
  const id: LightId = choice === "auto" ? (backlit ? "day" : closestLight(sample)) : choice;
  const grade = LIGHTS[id].grade;
  if (!backlit) {
    return {
      id,
      backlit: false,
      grade,
      exposure: 1,
      keyLift: 0.04,
      skinMix: DAY_SKIN,
      colorStrength: DAY_STRENGTH,
      meanClamp: MEAN_MOVE,
    };
  }
  const plateLuma =
    0.2126 * sample.plateLinear[0] * grade[0] +
    0.7152 * sample.plateLinear[1] * grade[1] +
    0.0722 * sample.plateLinear[2] * grade[2];
  const ratio = plateLuma / Math.max(sample.subjectLuma, 0.02);
  const exposure = Math.min(2.1, Math.max(1.35, Math.sqrt(ratio)));
  return {
    id,
    backlit: true,
    grade,
    exposure,
    keyLift: 0.2,
    skinMix: 0.4,
    colorStrength: DAY_STRENGTH,
    meanClamp: MEAN_MOVE,
  };
}

export function plateLuma(linearMean: [number, number, number]): number {
  return 0.2126 * linearMean[0] + 0.7152 * linearMean[1] + 0.0722 * linearMean[2];
}
