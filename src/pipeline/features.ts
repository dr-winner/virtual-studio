export type RealismFeatures = {
  temporal: boolean;
  guided: boolean;
  defringe: boolean;
  color: boolean;
  wrap: boolean;
  rim: boolean;
  shadow: boolean;
  defocus: boolean;
  grain: boolean;
  camera: boolean;
  /** Set furniture drawn in front of the person. */
  furniture: boolean;
};

export const DEFAULT_FEATURES: RealismFeatures = {
  temporal: true,
  guided: true,
  defringe: true,
  color: true,
  wrap: true,
  rim: true,
  shadow: true,
  defocus: true,
  grain: true,
  camera: true,
  furniture: false,
};

export function defaultFeatures(): RealismFeatures {
  return { ...DEFAULT_FEATURES };
}

export const FEATURE_CONTROLS: { key: keyof RealismFeatures; label: string }[] = [
  { key: "temporal", label: "Edge-aware temporal" },
  { key: "guided", label: "Guided upsample" },
  { key: "defringe", label: "Defringe" },
  { key: "color", label: "Lab color transfer" },
  { key: "wrap", label: "Light wrap" },
  { key: "rim", label: "Rim tint" },
  { key: "shadow", label: "Contact shadow" },
  { key: "defocus", label: "Defocus match" },
  { key: "grain", label: "Grain match" },
  { key: "camera", label: "Camera scale" },
  { key: "furniture", label: "Set desk" },
];

/** Partial grade. Skin is protected again in the shader, and these clamps keep the plate from repainting the person. */
export const LOOK = {
  colorStrength: 0.42,
  wrapStrength: 0.06,
  rimStrength: 0.06,
  shadowStrength: 0.48,
  contactStrength: 0.34,
};
