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

export function confidenceToBytes(mask: Float32Array): Uint8Array {
  const bytes = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ?? 0;
    bytes[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
  }
  return bytes;
}
