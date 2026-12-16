/**
 * Edge blend for one matte pixel. The shader in TEMPORAL_FRAG uses the same
 * stale-pixel rule: a background sample does not inherit an old foreground.
 */
export function temporalAlpha(
  curr: number,
  prev: number,
  dt: number,
  tau: number,
  enabled: boolean,
  reset: boolean,
): number {
  if (!enabled || reset) return curr;
  if (curr < 0.18 && prev > curr + 0.2) return curr;
  if (curr > 0.9 && prev > 0.82) return 1;
  const moving = Math.abs(curr - prev);
  const keep = moving <= 0.02 ? 0 : moving >= 0.16 ? 1 : (moving - 0.02) / 0.14;
  const edgeTau = 0.14 + (Math.min(0.2, Math.max(0.008, tau)) - 0.14) * keep;
  const k = 1 - Math.exp(-Math.max(dt, 0) / Math.max(edgeTau, 1e-3));
  return prev + (curr - prev) * k;
}
