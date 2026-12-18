import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * The face went transparent when a composite pass painted the plate through a
 * solid matte. Mean colour did not catch it. This drives both stock clips and
 * checks the matte core and that the window's edges are not in the face.
 * Skips when the dev server or a browser is not there.
 */

const CHROME = "/opt/google/chrome/chrome";
const PAGE = "http://127.0.0.1:5173/";

type Metrics = {
  interior: number | null;
  samples: number;
  correlation: number | null;
  sky: [number, number, number] | null;
};

async function loadBrowser(): Promise<{ launch: (options: object) => Promise<Browser> } | null> {
  const specs = ["puppeteer-core", "/tmp/measure/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js"];
  for (const spec of specs) {
    try {
      return (await import(spec)) as { launch: (options: object) => Promise<Browser> };
    } catch {
      // try the next place a local browser driver might be installed
    }
  }
  return null;
}

type Browser = { newPage: () => Promise<Page>; close: () => Promise<void> };
type Page = {
  setViewport: (v: object) => Promise<void>;
  goto: (url: string, opts: object) => Promise<void>;
  waitForFunction: (fn: () => boolean, opts: object) => Promise<void>;
  click: (sel: string) => Promise<void>;
  $: (sel: string) => Promise<{ evaluate: (fn: (n: { hidden: boolean }) => boolean) => Promise<boolean>; click: () => Promise<void> } | null>;
  evaluate: <T>(fn: (...args: never[]) => T | Promise<T>, ...args: unknown[]) => Promise<T>;
};

test("face and torso stay opaque on both stock clips", { timeout: 180_000 }, async (t) => {
  const up = await fetch(PAGE, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false);
  const browserMod = await loadBrowser();
  if (!up || !browserMod) {
    t.skip("dev server or puppeteer-core is not available");
    return;
  }
  const browser = await browserMod.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--window-size=1440,900"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(PAGE, { waitUntil: "networkidle0", timeout: 30000 });
    await page.waitForFunction(() => (document.querySelector("#program") as HTMLCanvasElement | null)?.width! > 100, { timeout: 20000 });
    await page.click("[data-testid=segmenter-modnet]");
    await page.waitForFunction(
      () => (document.querySelector("[data-testid=backend]")?.textContent ?? "").includes("MODNet") && !(document.querySelector("[data-testid=status]")?.textContent ?? "").includes("Loading"),
      { timeout: 120000 },
    );
    for (const [clip, fixture, at] of [
      ["call", "fixture-call", 2.5],
      ["desk", "fixture-desk", 2.2],
    ] as const) {
      const stop = await page.$("[data-testid=stop]");
      if (stop && (await stop.evaluate((n) => !n.hidden))) await stop.click();
      await page.click(`[data-testid=${fixture}]`);
      await waitLive(page);
      await seek(page, at);
      const metrics = await measure(page, at);
      assert.ok(metrics.interior !== null && metrics.samples > 500, `${clip} has no interior`);
      assert.ok(metrics.interior >= 0.97, `${clip} interior alpha ${metrics.interior}`);
      assert.ok(metrics.correlation !== null && Math.abs(metrics.correlation) < 0.2, `${clip} plate correlation ${metrics.correlation}`);
      assert.ok(metrics.sky !== null, `${clip} has no sky sample`);
      for (const channel of metrics.sky) {
        assert.ok(Math.abs(channel) < 12, `${clip} sky delta ${metrics.sky}`);
      }
    }
  } finally {
    await browser.close();
  }
});

async function waitLive(page: Page): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const ok = await page.evaluate(() => {
      const tally = document.querySelector("[data-testid=tally] span")?.textContent;
      const seg = parseFloat(document.querySelector("[data-testid=segment-ms]")?.textContent ?? "0");
      return tally === "Test input" && seg > 0;
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("clip did not start");
}

async function seek(page: Page, time: number): Promise<void> {
  await page.evaluate(async (t) => {
    const detail: { time: number; ready: Promise<void> | null } = { time: t, ready: null };
    window.dispatchEvent(new CustomEvent("vs-step", { detail }));
    await detail.ready;
  }, time);
}

async function measure(page: Page, time: number): Promise<Metrics> {
  await page.evaluate(async () => {
    const read = async (canvas: HTMLCanvasElement) => {
      const snap = new Image();
      snap.src = canvas.toDataURL("image/png");
      await snap.decode();
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const ctx = copy.getContext("2d");
      ctx?.drawImage(snap, 0, 0);
      return ctx?.getImageData(0, 0, copy.width, copy.height).data;
    };
    const canvas = document.querySelector("#program") as HTMLCanvasElement;
    const held = window as unknown as { __color?: Uint8ClampedArray };
    held.__color = await read(canvas);
  });
  await page.click("[data-testid=view-matte]");
  await seek(page, time);
  const metrics = await page.evaluate(async () => {
    const read = async (canvas: HTMLCanvasElement) => {
      const snap = new Image();
      snap.src = canvas.toDataURL("image/png");
      await snap.decode();
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const ctx = copy.getContext("2d");
      ctx?.drawImage(snap, 0, 0);
      return ctx?.getImageData(0, 0, copy.width, copy.height).data;
    };
    const canvas = document.querySelector("#program") as HTMLCanvasElement;
    const matte = await read(canvas);
    const color = (window as unknown as { __color?: Uint8ClampedArray }).__color;
    const image = new Image();
    image.src = "/sets/loft-window.jpg";
    await image.decode();
    const plateCanvas = document.createElement("canvas");
    plateCanvas.width = 1280;
    plateCanvas.height = 720;
    const plateCtx = plateCanvas.getContext("2d");
    plateCtx?.drawImage(image, 0, 0, 1280, 720);
    const plate = plateCtx?.getImageData(0, 0, 1280, 720).data;
    if (!color || !matte || !plate) return { interior: null, samples: 0, correlation: null, sky: null };
    const w = 1280;
    const h = 720;
    const alphaAt = (x: number, y: number) => (matte[(y * w + x) * 4] ?? 0) / 255;
    let samples = 0;
    let sum = 0;
    for (let y = 8; y < h - 8; y += 4) {
      for (let x = 8; x < w - 8; x += 4) {
        const a = alphaAt(x, y);
        if (a < 0.98) continue;
        if (alphaAt(x - 8, y - 8) < 0.9 || alphaAt(x + 8, y + 8) < 0.9 || alphaAt(x - 8, y + 8) < 0.9 || alphaAt(x + 8, y - 8) < 0.9) continue;
        samples++;
        sum += a;
      }
    }
    const rows: number[] = [];
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = 0; x < w; x += 8) if (alphaAt(x, y) > 0.2) n++;
      if (n > 4) rows.push(y);
    }
    const y0 = rows[0] ?? 0;
    const y1 = y0 + Math.floor(0.42 * ((rows[rows.length - 1] ?? y0) - y0));
    const luma = (buf: Uint8ClampedArray, i: number) => 0.2126 * (buf[i] ?? 0) + 0.7152 * (buf[i + 1] ?? 0) + 0.0722 * (buf[i + 2] ?? 0);
    let gx = 0, gy = 0, gxx = 0, gyy = 0, gxy = 0, gn = 0;
    for (let y = y0 + 1; y < y1; y += 2) {
      for (let x = 8; x < w - 8; x += 2) {
        if (alphaAt(x, y) < 0.98) continue;
        const i = (y * w + x) * 4;
        const df = luma(color, i) - luma(color, i - 4);
        const dp = luma(plate, i) - luma(plate, i - 4);
        gx += df; gy += dp; gxx += df * df; gyy += dp * dp; gxy += df * dp; gn++;
      }
    }
    let correlation: number | null = null;
    if (gn > 50) {
      const mx = gx / gn;
      const my = gy / gn;
      const den = Math.sqrt((gxx - gn * mx * mx) * (gyy - gn * my * my));
      correlation = den > 1e-6 ? (gxy - gn * mx * my) / den : 0;
    }
    let col = 0;
    let best = 0;
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let y = 80; y < 360; y += 2) if (alphaAt(x, y) > 0.4) n++;
      if (n > best) { best = n; col = x; }
    }
    let top = 0;
    for (let y = 0; y < h; y++) if (alphaAt(col, y) > 0.35) { top = y; break; }
    const sky: [number, number, number] = [0, 0, 0];
    let sn = 0;
    const take = (x: number, y: number) => {
      if (x < 8 || y < 8 || x >= w - 8 || y >= h - 8) return;
      if (alphaAt(x, y) > 0.02) return;
      const i = (y * w + x) * 4;
      sky[0] += (color[i] ?? 0) - (plate[i] ?? 0);
      sky[1] += (color[i + 1] ?? 0) - (plate[i + 1] ?? 0);
      sky[2] += (color[i + 2] ?? 0) - (plate[i + 2] ?? 0);
      sn++;
    };
    // A larger webcam head leaves little glass directly above the hair.
    // Sample the window beside the head, which is the plate that must stay undarkened.
    for (let y = 48; y < 200; y += 3) {
      for (const x of [col - 200, col + 200]) take(x, y);
    }
    return {
      interior: samples ? sum / samples : null,
      samples,
      correlation,
      sky: sn > 20 ? [sky[0] / sn, sky[1] / sn, sky[2] / sn] as [number, number, number] : null,
    };
  });
  await page.click("[data-testid=view-matte]");
  return metrics;
}
