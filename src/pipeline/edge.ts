/** Linear-light edge colour. The compositor's decontaminateEdge() matches this. */

export type Rgb = [number, number, number];

export function lumaOf(rgb: Rgb): number {
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

/** Channel spread, 0–1. A coloured rim is high; hair and a grey plate are not. */
export function satOf(rgb: Rgb): number {
  return Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
}

/**
 * Light wrap. Capped, then scaled by the plate luminance behind that edge.
 * A dark plate adds almost nothing. A bright plate cannot exceed the cap.
 */
export function wrapAmount(plateLuma: number, wrapStrength: number): number {
  const strength = Math.min(Math.max(wrapStrength, 0), 0.08);
  const behind = Math.min(Math.max(plateLuma, 0), 1);
  return strength * behind;
}

/**
 * Rim light. Zero when the edge is already as bright as the plate, otherwise
 * scaled by how much brighter the plate is, and capped.
 */
export function rimAmount(plateLuma: number, edgeLuma: number, rimStrength: number): number {
  const strength = Math.min(Math.max(rimStrength, 0), 0.05);
  const behind = Math.min(Math.max(plateLuma, 0), 0.55);
  const headroom = Math.min(Math.max(plateLuma - edgeLuma, 0), 0.25);
  return strength * behind * headroom;
}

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

/**
 * Unpremultiplied edge colour. Chroma comes from the interior. A feather
 * pixel (alpha under 0.72) keeps its own luminance so a dark neighbour is
 * not copied onto a partial alpha and drawn as a black contour. A nearly
 * opaque spill only eases part of the way toward the interior.
 */
export function decontaminateEdge(edge: Rgb, interior: Rgb, plate: Rgb, wrapStrength: number, alpha = 1): Rgb {
  const inY = lumaOf(interior);
  const plateY = lumaOf(plate);
  const edgeY = lumaOf(edge);
  const wrap = wrapAmount(plateY, wrapStrength);
  const cap = inY * 1.02 + wrap;
  const y = alpha < 0.72 || edgeY <= cap ? edgeY : edgeY * 0.55 + cap * 0.45;
  const out: Rgb = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const chroma = (interior[i]! - inY) * 0.92;
    out[i] = Math.max(0, y + chroma);
  }
  return out;
}

/** Soft ramp shared with the compositor. The core stays opaque. */
export function featherAlpha(alpha: number): number {
  const t = Math.min(1, Math.max(0, (alpha - 0.02) / 0.63));
  const smooth = t * t * (3 - 2 * t);
  return alpha * 0.35 + smooth * 0.65;
}

export type BleedNeighbor = { rgb: Rgb; alpha: number; dist: number };

/**
 * How much of a semi-transparent edge pixel is replaced by interior colour.
 * Opaque cores stay put. The compositor's bleedInterior() uses the same ramp.
 */
export function bleedWeight(alpha: number): number {
  if (alpha <= 0.05 || alpha >= 0.92) return 0;
  if (alpha <= 0.62) return 1;
  const t = Math.min(1, Math.max(0, (alpha - 0.62) / (0.92 - 0.62)));
  const s = t * t * (3 - 2 * t);
  return 1 - s;
}

/**
 * Inward foreground bleed. A fringe pixel takes the nearest opaque neighbour
 * inside 2–4px (highest alpha on that ring) so a bright wall does not stay
 * in the unpremultiplied colour. Alpha is unchanged; premultiply does the blend.
 */
export function bleedEdge(edge: Rgb, alpha: number, neighbors: BleedNeighbor[]): Rgb {
  const w = bleedWeight(alpha);
  if (w <= 0) return edge;
  let best: BleedNeighbor | null = null;
  for (const n of neighbors) {
    if (n.dist < 2 || n.dist > 4 || n.alpha < 0.72) continue;
    const nearer = !best || n.dist < best.dist - 0.01;
    const higher = !!best && Math.abs(n.dist - best.dist) <= 0.01 && n.alpha > best.alpha;
    if (nearer || higher) best = n;
  }
  if (!best) return edge;
  return [0, 1, 2].map((i) => (edge[i] ?? 0) * (1 - w) + (best!.rgb[i] ?? 0) * w) as Rgb;
}

/** Premultiplied composite: foreground times alpha, plate times the rest. */
export function premultiply(fg: Rgb, plate: Rgb, alpha: number): Rgb {
  const a = featherAlpha(alpha);
  return [0, 1, 2].map((i) => (fg[i] ?? 0) * a + (plate[i] ?? 0) * (1 - a)) as Rgb;
}

/**
 * 0 background, 1 edge band, 2 interior.
 * The edge band is the feather and any opaque pixel within `radius` of background.
 */
export function edgeBandMask(alpha: Float32Array, width: number, height: number, radius = 3): Uint8Array {
  const mask = new Uint8Array(width * height);
  const at = (x: number, y: number) => alpha[y * width + x] ?? 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = at(x, y);
      if (a < 0.45) continue;
      let near = a < 0.92;
      for (let dy = -radius; dy <= radius && !near; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= width || yy >= height || at(xx, yy) < 0.2) near = true;
        }
      }
      mask[y * width + x] = near ? 1 : 2;
    }
  }
  return mask;
}

/** Halo of the edge band against the interior. Both are mean linear RGB. */
export function measureEdgeBand(
  rgb: ArrayLike<number>,
  alpha: Float32Array,
  width: number,
  height: number,
  radius = 3,
): { luma: number; sat: number; edgeCount: number; interiorCount: number } {
  const mask = edgeBandMask(alpha, width, height, radius);
  let edgeL = 0;
  let edgeS = 0;
  let edgeN = 0;
  let inL = 0;
  let inS = 0;
  let inN = 0;
  for (let i = 0; i < mask.length; i++) {
    const kind = mask[i] ?? 0;
    if (kind === 0) continue;
    const o = i * 3;
    const c: Rgb = [rgb[o] ?? 0, rgb[o + 1] ?? 0, rgb[o + 2] ?? 0];
    if (kind === 1) {
      edgeL += lumaOf(c);
      edgeS += satOf(c);
      edgeN++;
    } else {
      inL += lumaOf(c);
      inS += satOf(c);
      inN++;
    }
  }
  const halo = edgeHalo(
    edgeN ? edgeL / edgeN : 0,
    edgeN ? edgeS / edgeN : 0,
    inN ? inL / inN : 0,
    inN ? inS / inN : 0,
  );
  return { luma: halo.luma, sat: halo.sat, edgeCount: edgeN, interiorCount: inN };
}
