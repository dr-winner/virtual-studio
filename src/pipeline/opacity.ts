/** Interior of the person, away from the feather, must stay fully opaque. */
export const INTERIOR_MIN = 0.97;

/**
 * Mean alpha of pixels whose neighbourhood is also the person.
 * The ring around the silhouette is excluded, so a soft hair edge does not
 * pull the score down. Returns null when there is no interior.
 */
export function interiorMean(mask: Float32Array, width: number, height: number, radius = 6): number | null {
  if (width < 3 || height < 3 || mask.length < width * height) return null;
  let sum = 0;
  let n = 0;
  const step = Math.max(1, Math.round(Math.min(width, height) / 180));
  for (let y = radius; y < height - radius; y += step) {
    for (let x = radius; x < width - radius; x += step) {
      const center = mask[y * width + x] ?? 0;
      if (center < INTERIOR_MIN) continue;
      let solid = true;
      for (const oy of [-radius, 0, radius]) {
        for (const ox of [-radius, 0, radius]) {
          if ((mask[(y + oy) * width + (x + ox)] ?? 0) < 0.85) solid = false;
        }
      }
      if (!solid) continue;
      sum += center;
      n++;
    }
  }
  return n >= 8 ? sum / n : null;
}

export function interiorHolds(mask: Float32Array, width: number, height: number): boolean {
  const mean = interiorMean(mask, width, height);
  return mean !== null && mean >= INTERIOR_MIN;
}
