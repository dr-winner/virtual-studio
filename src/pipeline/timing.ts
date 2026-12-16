/**
 * File playback, including the offline kit, times the temporal blend from the
 * media clock. Wall time would freeze the blend on a fast render and smear it
 * on a slow one. A camera has no media clock and stays on the wall clock.
 */

export function mediaStepSeconds(previous: number | null, current: number, duration: number): number {
  if (previous === null || !Number.isFinite(current)) return 1 / 30;
  let delta = current - previous;
  if (Number.isFinite(duration) && duration > 0 && delta < -1e-3) delta += duration;
  if (delta <= 1e-4) return 0;
  return Math.min(0.5, delta);
}

/** Offline renders segment every frame. Live playback keeps the quality preset. */
export function segmentEveryFor(offline: boolean, levelEvery: number): number {
  return offline ? 1 : levelEvery;
}
