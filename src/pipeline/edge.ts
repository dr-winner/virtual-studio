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
 * Replace an edge pixel so the source background cannot sit on the hair.
 * Chroma comes from the interior only. The plate's colour is not mixed back
 * in. Luma cannot exceed the interior plus a wrap scaled by the plate.
 */
export function decontaminateEdge(edge: Rgb, interior: Rgb, plate: Rgb, wrapStrength: number): Rgb {
  const inY = lumaOf(interior);
  const plateY = lumaOf(plate);
  const edgeY = lumaOf(edge);
  const wrap = wrapAmount(plateY, wrapStrength);
  const y = Math.min(edgeY, inY * 1.02 + wrap);
  const out: Rgb = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const chroma = (interior[i]! - inY) * 0.92;
    out[i] = Math.max(0, y + chroma);
  }
  return out;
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
