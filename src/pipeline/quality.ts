export type QualityLevel = 0 | 1 | 2;

export type QualitySettings = {
  level: QualityLevel;
  segmentEvery: number;
  bilateralRadius: number;
  shadowPasses: number;
  drawWidth: number;
  drawHeight: number;
  targetFps: number;
};

// Adaptation sheds segment rate and filter cost. The plate stays 1280×720:
// a smaller picture hides the edge problems this pass is trying to see.
const PRESETS: Record<QualityLevel, Omit<QualitySettings, "level">> = {
  2: { segmentEvery: 1, bilateralRadius: 4, shadowPasses: 2, drawWidth: 1280, drawHeight: 720, targetFps: 30 },
  1: { segmentEvery: 2, bilateralRadius: 3, shadowPasses: 1, drawWidth: 1280, drawHeight: 720, targetFps: 30 },
  0: { segmentEvery: 3, bilateralRadius: 2, shadowPasses: 1, drawWidth: 1280, drawHeight: 720, targetFps: 24 },
};

export function qualitySettings(level: QualityLevel): QualitySettings {
  return { level, ...PRESETS[level] };
}

export type QualityClock = {
  level: QualityLevel;
  lastChangeMs: number;
};

export function initialQuality(nowMs: number): QualityClock {
  return { level: 2, lastChangeMs: nowMs };
}

/**
 * Step from frame-time trend. The browser cannot read thermal state, so a
 * rising median frame time is the throttle signal. Hysteresis avoids flapping.
 */
export function stepQuality(clock: QualityClock, frameTimesMs: number[], nowMs: number): QualityClock {
  if (nowMs - clock.lastChangeMs < 1600) return clock;
  if (frameTimesMs.length < 10) return clock;
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  if (median > 42 && clock.level > 0) {
    return { level: (clock.level - 1) as QualityLevel, lastChangeMs: nowMs };
  }
  if (median < 26 && clock.level < 2) {
    return { level: (clock.level + 1) as QualityLevel, lastChangeMs: nowMs };
  }
  return clock;
}
