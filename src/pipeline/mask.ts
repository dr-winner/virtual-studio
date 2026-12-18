export type Bounds = { x: number; y: number; width: number; height: number };

export function centerMean(mask: Float32Array, w: number, h: number): number {
  const x0 = Math.floor(w * 0.35);
  const x1 = Math.max(x0 + 1, Math.ceil(w * 0.65));
  const y0 = Math.floor(h * 0.3);
  const y1 = Math.max(y0 + 1, Math.ceil(h * 0.7));
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    const row = y * w;
    for (let x = x0; x < x1; x++) {
      sum += mask[row + x] ?? 0;
      n++;
    }
  }
  return n ? sum / n : 0;
}

export function borderMean(mask: Float32Array, w: number, h: number): number {
  const band = Math.max(1, Math.floor(Math.min(w, h) * 0.08));
  let sum = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    const edgeY = y < band || y >= h - band;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (edgeY || x < band || x >= w - band) {
        sum += mask[row + x] ?? 0;
        n++;
      }
    }
  }
  return n ? sum / n : 0;
}

/** Person confidence should be high in the middle and low at the edge. */
export function shouldInvertMask(mask: Float32Array, w: number, h: number): boolean {
  const center = centerMean(mask, w, h);
  const border = borderMean(mask, w, h);
  return border > center + 0.12 && center < 0.5;
}

export function invertInPlace(mask: Float32Array): void {
  for (let i = 0; i < mask.length; i++) mask[i] = 1 - (mask[i] ?? 0);
}

/**
 * Drop disconnected false positives (a plant, a chair) while keeping the soft
 * edge of the largest region. Pixels under the threshold are left alone unless
 * they sit on the fringe of a rejected blob.
 */
export function keepLargestComponent(mask: Float32Array, w: number, h: number, threshold = 0.22): void {
  const labels = new Int32Array(mask.length);
  const stack = new Int32Array(mask.length);
  let bestLabel = 0;
  let bestCount = 0;
  let label = 0;
  for (let i = 0; i < mask.length; i++) {
    if (labels[i] || (mask[i] ?? 0) < threshold) continue;
    label++;
    let count = 0;
    let sp = 0;
    stack[sp++] = i;
    labels[i] = label;
    while (sp > 0) {
      const cur = stack[--sp] ?? 0;
      count++;
      const x = cur % w;
      const y = (cur / w) | 0;
      if (x > 0) sp = push(mask, labels, stack, sp, cur - 1, label, threshold);
      if (x + 1 < w) sp = push(mask, labels, stack, sp, cur + 1, label, threshold);
      if (y > 0) sp = push(mask, labels, stack, sp, cur - w, label, threshold);
      if (y + 1 < h) sp = push(mask, labels, stack, sp, cur + w, label, threshold);
    }
    if (count > bestCount) {
      bestCount = count;
      bestLabel = label;
    }
  }
  if (bestCount < 16) return;
  const kill = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    const id = labels[i] ?? 0;
    if (id !== 0 && id !== bestLabel) kill[i] = 1;
  }
  for (let pass = 0; pass < 2; pass++) {
    const next = kill.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!kill[i]) continue;
        if (x > 0) next[i - 1] = 1;
        if (x + 1 < w) next[i + 1] = 1;
        if (y > 0) next[i - w] = 1;
        if (y + 1 < h) next[i + w] = 1;
      }
    }
    kill.set(next);
  }
  for (let i = 0; i < mask.length; i++) {
    if (kill[i]) mask[i] = 0;
  }
}

/**
 * Fill holes a couple of pixels across. A gap that is mostly surrounded by
 * the person becomes person; the outside of the silhouette is left alone.
 */
export function fillSmallHoles(mask: Float32Array, w: number, h: number, radius = 2): void {
  const next = new Float32Array(mask.length);
  next.set(mask);
  const side = radius * 2 + 1;
  const need = Math.ceil(side * side * 0.62);
  for (let y = radius; y < h - radius; y++) {
    for (let x = radius; x < w - radius; x++) {
      const i = y * w + x;
      if ((mask[i] ?? 0) >= 0.45) continue;
      let hi = 0;
      let sum = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const row = (y + dy) * w + x;
        for (let dx = -radius; dx <= radius; dx++) {
          const v = mask[row + dx] ?? 0;
          if (v >= 0.45) {
            hi++;
            sum += v;
          }
        }
      }
      if (hi >= need) next[i] = sum / hi;
    }
  }
  mask.set(next);
}

function erodeBinary(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(src.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (src[i] && src[i - 1] && src[i + 1] && src[i - w] && src[i + w]) out[i] = 1;
    }
  }
  return out;
}

function dilateBinary(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(h - 1, y + radius);
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let yy = y0; yy <= y1; yy++) {
        const row = yy * w;
        for (let xx = x0; xx <= x1; xx++) out[row + xx] = 1;
      }
    }
  }
  return out;
}

/**
 * Break a thin bridge (a chair fused to a shoulder), keep the largest core,
 * and drop matte that is not part of that body. A one-pixel erosion that
 * deletes the whole person is ignored.
 */
export function keepCore(mask: Float32Array, w: number, h: number): void {
  const core = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) if ((mask[i] ?? 0) >= 0.32) core[i] = 1;
  // Two erosions break a neck a few pixels wide (a chair fused to a shoulder
  // or a curl) without requiring the bridge to be a single pixel.
  let eroded = erodeBinary(core, w, h);
  eroded = erodeBinary(eroded, w, h);
  let erodedCount = 0;
  for (let i = 0; i < eroded.length; i++) erodedCount += eroded[i] ?? 0;
  if (erodedCount < 16) {
    eroded = erodeBinary(core, w, h);
    erodedCount = 0;
    for (let i = 0; i < eroded.length; i++) erodedCount += eroded[i] ?? 0;
  }
  if (erodedCount < 16) return;
  const tmp = new Float32Array(mask.length);
  for (let i = 0; i < eroded.length; i++) if (eroded[i]) tmp[i] = 1;
  keepLargestComponent(tmp, w, h, 0.5);
  const kept = new Uint8Array(mask.length);
  let keptCount = 0;
  for (let i = 0; i < tmp.length; i++) {
    if ((tmp[i] ?? 0) >= 0.5) {
      kept[i] = 1;
      keptCount++;
    }
  }
  if (keptCount < 16) return;
  const near = dilateBinary(kept, w, h, 4);
  for (let i = 0; i < mask.length; i++) {
    if (!near[i]) mask[i] = 0;
  }
}

function push(
  mask: Float32Array,
  labels: Int32Array,
  stack: Int32Array,
  sp: number,
  index: number,
  label: number,
  threshold: number,
): number {
  if (labels[index] || (mask[index] ?? 0) < threshold) return sp;
  labels[index] = label;
  stack[sp] = index;
  return sp + 1;
}

export function boundsOf(mask: Float32Array, w: number, h: number, threshold = 0.4): Bounds | null {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let n = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if ((mask[row + x] ?? 0) >= threshold) {
        n++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (n < w * h * 0.01 || maxX < 0) return null;
  return {
    x: minX / w,
    y: minY / h,
    width: (maxX - minX + 1) / w,
    height: (maxY - minY + 1) / h,
  };
}

export type PortraitCue = {
  /** Eye line, 0–1, x right, y down. */
  eyeX: number;
  eyeY: number;
  /** Head height as a fraction of the frame. */
  head: number;
};

/**
 * Head scale and eye line from the width profile under the crown.
 * A desk attached to the matte is wider and lower, so it does not set the scale.
 */
export function portraitCue(mask: Float32Array, w: number, h: number): PortraitCue | null {
  const threshold = 0.35;
  const widths = new Int32Array(h);
  let top = -1;
  for (let y = 0; y < h; y++) {
    let minX = w;
    let maxX = -1;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if ((mask[row + x] ?? 0) >= threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    if (maxX >= 0) {
      widths[y] = maxX - minX + 1;
      if (top < 0 && widths[y]! > w * 0.015) top = y;
    }
  }
  if (top < 0) return null;
  const band0 = Math.min(h - 1, top + Math.max(1, Math.round(h * 0.03)));
  const band1 = Math.min(h - 1, top + Math.max(band0 - top + 1, Math.round(h * 0.14)));
  const samples: number[] = [];
  for (let y = band0; y <= band1; y++) {
    const width = widths[y] ?? 0;
    if (width > 0) samples.push(width);
  }
  if (samples.length < 1) return null;
  samples.sort((a, b) => a - b);
  const headW = samples[Math.floor(samples.length / 2)] ?? 0;
  if (headW < 4) return null;
  const headPx = Math.min(h * 0.62, Math.max(h * 0.08, headW * 1.35));
  const eyeRow = Math.min(h - 1, Math.max(0, top + Math.round(headPx * 0.42)));
  const row = eyeRow * w;
  let sum = 0;
  let n = 0;
  for (let x = 0; x < w; x++) {
    if ((mask[row + x] ?? 0) >= threshold) {
      sum += x;
      n++;
    }
  }
  if (n < 2) return null;
  return {
    eyeX: (sum / n + 0.5) / w,
    eyeY: (eyeRow + 0.5) / h,
    head: headPx / h,
  };
}

/** Width of the matte a little below the eyes, as a fraction of the frame. */
export function shoulderSpan(mask: Float32Array, w: number, h: number, cue: PortraitCue): number | null {
  const y = Math.min(h - 1, Math.max(0, Math.round((cue.eyeY + cue.head * 0.9) * h)));
  const row = y * w;
  let minX = w;
  let maxX = -1;
  for (let x = 0; x < w; x++) {
    if ((mask[row + x] ?? 0) < 0.45) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  if (maxX < minX) return null;
  const span = (maxX - minX + 1) / w;
  return span > 0.05 ? span : null;
}

/**
 * True when the middle of the matte hangs below the outer sides, which is
 * forearms and hands in front of the torso. A torso that runs off the frame
 * does not.
 */
/**
 * A laptop or phone in front of the person becomes a narrow plateau under the
 * arms. Drop that tail. A torso that simply gets a little narrower stays.
 */
export function trimForegroundProp(mask: Float32Array, w: number, h: number): void {
  const threshold = 0.5;
  const widths = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0;
    const row = y * w;
    for (let x = 0; x < w; x++) if ((mask[row + x] ?? 0) >= threshold) n++;
    widths[y] = n;
  }
  const yStart = Math.floor(h * 0.4);
  let peak = 0;
  let peakY = yStart;
  for (let y = yStart; y < h; y++) {
    const width = widths[y] ?? 0;
    if (width > peak) {
      peak = width;
      peakY = y;
    }
  }
  if (peak < w * 0.08) return;
  let cut = -1;
  let narrow = 0;
  for (let y = peakY; y < h; y++) {
    if ((widths[y] ?? 0) < peak * 0.45) narrow++;
    else narrow = 0;
    if (narrow >= 3) {
      cut = y - 2;
      break;
    }
  }
  if (cut < 0) return;
  let last = cut;
  for (let y = cut; y < h; y++) if ((widths[y] ?? 0) > 0) last = y;
  const tail = last - cut + 1;
  if (tail < 6 || tail > h * 0.2) return;
  let tailPeak = 0;
  for (let y = cut; y < h; y++) tailPeak = Math.max(tailPeak, widths[y] ?? 0);
  if (tailPeak > peak * 0.45 || tailPeak < 8) return;
  const y0 = Math.max(0, cut - 1);
  for (let y = y0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) mask[row + x] = 0;
  }
}

export function handsForward(mask: Float32Array, width: number, height: number): boolean {
  const threshold = 0.28;
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if ((mask[row + x] ?? 0) < threshold) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right - left < 8 || bottom - top < 8) return false;
  const span = right - left;
  const bottomOf = (x0: number, x1: number): number => {
    for (let y = height - 1; y >= 0; y--) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) {
        if ((mask[row + x] ?? 0) >= threshold) return y / height;
      }
    }
    return 0;
  };
  const outer = Math.max(
    bottomOf(left, left + Math.max(1, Math.round(span * 0.18))),
    bottomOf(right - Math.max(1, Math.round(span * 0.18)), right),
  );
  const center = bottomOf(
    left + Math.round(span * 0.35),
    right - Math.round(span * 0.35),
  );
  return center - outer > 0.035;
}

/** Probabilities under this are background, a chair ghost, or a dark blob. */
export const GHOST_ALPHA = 0.3;

/** Drop weak mask pixels so they cannot bridge a chair or a blob onto the body. */
export function crushGhostAlpha(mask: Float32Array, cutoff = GHOST_ALPHA): void {
  for (let i = 0; i < mask.length; i++) {
    if ((mask[i] ?? 0) < cutoff) mask[i] = 0;
  }
}

/**
 * Confident-core curve. The refine shader's shapeAlpha() uses the same
 * thresholds: under 0.30 is empty, 0.55 and above is opaque, and the band
 * between is a smoothstep from 0.28 to 0.62 so the edge stays a few pixels soft.
 */
export function confidentCoreAlpha(alpha: number): number {
  if (alpha < 0.3) return 0;
  if (alpha >= 0.55) return 1;
  const t = Math.min(1, Math.max(0, (alpha - 0.28) / (0.62 - 0.28)));
  return t * t * (3 - 2 * t);
}

/** Apply confidentCoreAlpha across a mask. Display still feathers in the shader. */
export function applyConfidentCore(mask: Float32Array): void {
  for (let i = 0; i < mask.length; i++) mask[i] = confidentCoreAlpha(mask[i] ?? 0);
}

export function confidenceToBytes(mask: Float32Array): Uint8Array {
  const bytes = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ?? 0;
    bytes[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
  }
  return bytes;
}
