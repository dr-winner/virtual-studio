import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Headless stepping and the chest-up anchor on a real composite.
 * Skips unless the dev server, the stock clips, and a browser are present.
 *
 * Contract, also in BUILD.md: dispatch `vs-step` with `{ time, ready }` and
 * await `ready`. The canvas then shows that decoded frame.
 */

const CHROME = "/opt/google/chrome/chrome";
const PAGE = "http://127.0.0.1:5173/?offline=1&segmenter=mediapipe-selfie";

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
  evaluate: <T>(fn: (...args: never[]) => T | Promise<T>, ...args: unknown[]) => Promise<T>;
};

test("offline steps keep a subject and pin a chest-up crop to the frame bottom", { timeout: 180_000 }, async (t) => {
  const up = await fetch(PAGE, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false);
  const browserMod = await loadBrowser();
  const clips = await fetch("http://127.0.0.1:5173/fixtures/mixkit-4834-desk.mp4", { method: "HEAD" }).then((r) => r.ok).catch(() => false);
  if (!up || !browserMod || !clips) {
    t.skip("dev server, stock clips, or puppeteer-core is not available");
    return;
  }
  const browser = await browserMod.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(PAGE, { waitUntil: "networkidle0", timeout: 30000 });
    await page.waitForFunction(() => (document.querySelector("#program") as HTMLCanvasElement | null)?.width! > 100, { timeout: 20000 });
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-testid=fixture-desk]")?.click());
    for (let i = 0; i < 80; i++) {
      const live = await page.evaluate(() => {
        const tally = document.querySelector("[data-testid=tally] span")?.textContent;
        const seg = parseFloat(document.querySelector("[data-testid=segment-ms]")?.textContent ?? "0");
        return tally === "Test input" && seg > 0;
      });
      if (live) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    await page.evaluate(() => document.querySelector<HTMLInputElement>("[data-testid=view-matte]")?.click());
    for (const time of [0.4, 0.8, 1.2]) {
      const shot = await page.evaluate(async (t) => {
        const detail: { time: number; ready: Promise<void> | null } = { time: t, ready: null };
        window.dispatchEvent(new CustomEvent("vs-step", { detail }));
        await detail.ready;
        const src = document.querySelector("#program") as HTMLCanvasElement;
        const copy = document.createElement("canvas");
        copy.width = src.width;
        copy.height = src.height;
        const ctx = copy.getContext("2d");
        ctx?.drawImage(src, 0, 0);
        const data = ctx?.getImageData(0, 0, copy.width, copy.height).data;
        if (!data) return { white: 0, bottom: -1, height: copy.height };
        let white = 0;
        let bottom = -1;
        for (let y = 0; y < copy.height; y++) {
          for (let x = 0; x < copy.width; x++) {
            if ((data[(y * copy.width + x) * 4] ?? 0) > 40) {
              white++;
              bottom = y;
            }
          }
        }
        return { white, bottom, height: copy.height };
      }, time);
      assert.ok(shot.white > 1000, `time ${time} subject pixels ${shot.white}`);
      assert.ok(shot.height - 1 - shot.bottom <= 2, `time ${time} bottom gap ${shot.height - 1 - shot.bottom}`);
    }
  } finally {
    await browser.close();
  }
});

test("frame 0 of a stepped clip uses the selected set, not the default plate", { timeout: 180_000 }, async (t) => {
  const pageUrl = "http://127.0.0.1:5173/?offline=1&segmenter=mediapipe-selfie";
  const up = await fetch(pageUrl, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false);
  const browserMod = await loadBrowser();
  const clips = await fetch("http://127.0.0.1:5173/fixtures/mixkit-4834-desk.mp4", { method: "HEAD" }).then((r) => r.ok).catch(() => false);
  if (!up || !browserMod || !clips) {
    t.skip("dev server, stock clips, or puppeteer-core is not available");
    return;
  }
  const browser = await browserMod.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(pageUrl, { waitUntil: "networkidle0", timeout: 30000 });
    await page.waitForFunction(() => (document.querySelector("#program") as HTMLCanvasElement | null)?.width! > 100, { timeout: 20000 });
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-testid=fixture-desk]")?.click());
    for (let i = 0; i < 80; i++) {
      const live = await page.evaluate(() => {
        const tally = document.querySelector("[data-testid=tally] span")?.textContent;
        const seg = parseFloat(document.querySelector("[data-testid=segment-ms]")?.textContent ?? "0");
        return tally === "Test input" && seg > 0;
      });
      if (live) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    const shot = await page.evaluate(async () => {
      const cafe = document.querySelector<HTMLInputElement>("[data-testid=variant-comfy-cafe]");
      cafe?.click();
      const detail: { time: number; ready: Promise<void> | null } = { time: 0, ready: null };
      window.dispatchEvent(new CustomEvent("vs-step", { detail }));
      await detail.ready;
      const src = document.querySelector("#program") as HTMLCanvasElement;
      const copy = document.createElement("canvas");
      copy.width = src.width;
      copy.height = src.height;
      const ctx = copy.getContext("2d", { willReadFrequently: true });
      ctx?.drawImage(src, 0, 0);
      const frame = ctx?.getImageData(0, 0, copy.width, copy.height).data;
      async function plate(url: string): Promise<Uint8ClampedArray | null> {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = copy.width;
        c.height = copy.height;
        const g = c.getContext("2d", { willReadFrequently: true });
        g?.drawImage(img, 0, 0, c.width, c.height);
        return g?.getImageData(0, 0, c.width, c.height).data ?? null;
      }
      const cafePlate = await plate("/sets/comfy-cafe.jpg");
      const loftPlate = await plate("/sets/loft-window.jpg");
      if (!frame || !cafePlate || !loftPlate) return null;
      const spots = [
        [0.05, 0.08],
        [0.95, 0.1],
        [0.08, 0.2],
        [0.92, 0.22],
      ];
      let cafeDist = 0;
      let loftDist = 0;
      for (const [fx, fy] of spots) {
        const x = Math.min(copy.width - 1, Math.floor(fx! * copy.width));
        const y = Math.min(copy.height - 1, Math.floor(fy! * copy.height));
        const i = (y * copy.width + x) * 4;
        for (let c = 0; c < 3; c++) {
          cafeDist += Math.abs((frame[i + c] ?? 0) - (cafePlate[i + c] ?? 0));
          loftDist += Math.abs((frame[i + c] ?? 0) - (loftPlate[i + c] ?? 0));
        }
      }
      const selected = document.querySelector<HTMLInputElement>("[data-testid=variant-comfy-cafe]")?.checked ?? false;
      return { cafeDist, loftDist, selected };
    });
    assert.ok(shot, "frame 0 could not be read");
    assert.equal(shot.selected, true);
    assert.ok(shot.cafeDist + 30 < shot.loftDist, `frame 0 closer to loft (${shot.loftDist}) than cafe (${shot.cafeDist})`);
  } finally {
    await browser.close();
  }
});
