import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { test } from "node:test";

/**
 * Framing, skin colour, and matte residue on a real composite.
 * Skips unless the dev server, the stock clips, and a browser are all present.
 */

const CHROME = "/opt/google/chrome/chrome";
const PAGE = "http://127.0.0.1:5173/?offline=1&segmenter=mediapipe-selfie&desk=1";
const DESK_EDGE = 0.86;

type Shot = {
  cut: boolean;
  bottom: number;
  occluded: boolean;
  skinBlue: number;
  skinSpread: number;
  parts: number;
  samples: number;
  png?: string;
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

test("seated composites hide the crop, keep skin warm, and drop residue", { timeout: 300_000 }, async (t) => {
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
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--window-size=1440,900"],
  });
  const saveDir = process.env.SAVE_FRAMES;
  if (saveDir) mkdirSync(saveDir, { recursive: true });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(PAGE, { waitUntil: "networkidle0", timeout: 30000 });
    await page.waitForFunction(() => (document.querySelector("#program") as HTMLCanvasElement | null)?.width! > 100, { timeout: 20000 });
    for (const [name, fixture] of [
      ["seated", "fixture-desk"],
      ["backlit", "fixture-call"],
    ] as const) {
      const stop = await page.$("[data-testid=stop]");
      if (stop && (await stop.evaluate((n) => !n.hidden))) await stop.click();
      await page.click(`[data-testid=${fixture}]`);
      await waitLive(page);
      for (let step = 1; step <= 8; step++) await seek(page, step * 0.2);
      const shot = await measure(page);
      if (saveDir && shot.png) writeFileSync(`${saveDir}/${name}.png`, Buffer.from(shot.png, "base64"));
      if (shot.samples < 20) throw new Error(`${name} head sample was empty (${shot.samples}), bottom ${shot.bottom}, parts ${shot.parts}`);
      assert.equal(shot.cut, false, `${name} has a horizontal cut above the desk`);
      assert.ok(shot.bottom >= DESK_EDGE - 0.02, `${name} crop ends at ${shot.bottom}, desk ${DESK_EDGE}`);
      assert.equal(shot.occluded, true, `${name} torso is not behind the desk`);
      assert.ok(shot.skinBlue < 8, `${name} skin is blue by ${shot.skinBlue}`);
      assert.ok(shot.skinSpread > 10, `${name} skin chroma collapsed (${shot.skinSpread})`);
      assert.equal(shot.parts, 1, `${name} matte has ${shot.parts} pieces`);
    }
  } finally {
    await browser.close();
  }
});

async function waitLive(page: Page): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const ok = await page.evaluate(() => {
      const tally = document.querySelector("[data-testid=tally] span")?.textContent;
      const seg = parseFloat(document.querySelector("[data-testid=segment-ms]")?.textContent ?? "0");
      const status = document.querySelector("[data-testid=status]")?.textContent ?? "";
      return tally === "Test input" && seg > 0 && !status.includes("Loading");
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("clip did not start");
}

async function seek(page: Page, time: number): Promise<void> {
  await page.evaluate((t) => {
    window.dispatchEvent(new CustomEvent("vs-freeze", { detail: t }));
  }, time);
  await new Promise((r) => setTimeout(r, 700));
}

async function measure(page: Page): Promise<Shot> {
  const colorPng = await page.evaluate(() => {
    const canvas = document.querySelector("#program") as HTMLCanvasElement;
    return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
  });
  await page.evaluate((png: string) => {
    (window as unknown as { __lastColor?: string }).__lastColor = `data:image/png;base64,${png}`;
  }, colorPng);
  await page.click("[data-testid=view-matte]");
  await seek(page, 1.64);
  const metrics = await page.evaluate(async (deskEdge: number) => {
    const canvas = document.querySelector("#program") as HTMLCanvasElement;
    const snap = new Image();
    snap.src = canvas.toDataURL("image/png");
    await snap.decode();
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d");
    ctx?.drawImage(snap, 0, 0);
    const matte = ctx?.getImageData(0, 0, copy.width, copy.height).data;
    const colorImg = new Image();
    colorImg.src = (window as unknown as { __lastColor?: string }).__lastColor ?? "";
    if (!matte || !colorImg.src) return null;
    await colorImg.decode();
    const colorCopy = document.createElement("canvas");
    colorCopy.width = copy.width;
    colorCopy.height = copy.height;
    const colorCtx = colorCopy.getContext("2d");
    colorCtx?.drawImage(colorImg, 0, 0);
    const color = colorCtx?.getImageData(0, 0, copy.width, copy.height).data;
    if (!color) return null;
    const w = copy.width;
    const h = copy.height;
    const alpha = (x: number, y: number) => (matte[(y * w + x) * 4] ?? 0) / 255;
    const x0 = Math.floor(w * 0.3);
    const x1 = Math.floor(w * 0.7);
    const widths: number[] = [];
    let peak = 0;
    let bottom = 0;
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = x0; x < x1; x += 2) if (alpha(x, y) > 0.45) n++;
      widths.push(n);
      if (n > peak) peak = n;
      if (n > peak * 0.2 && n > 4) bottom = y;
    }
    const edge = Math.round(deskEdge * h);
    let cut = false;
    for (let y = Math.floor(h * 0.2); y < edge - 12; y++) {
      if ((widths[y] ?? 0) > peak * 0.35 && (widths[y + 3] ?? 0) < peak * 0.12) cut = true;
    }
    let col = Math.floor(w / 2);
    let best = 0;
    for (let x = x0; x < x1; x += 2) {
      let n = 0;
      for (let y = 0; y < edge; y += 2) if (alpha(x, y) > 0.45) n++;
      if (n > best) {
        best = n;
        col = x;
      }
    }
    const under = Math.min(h - 2, edge + 14);
    const occluded = alpha(col, under) > 0.35;
    const pix = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      return [color[i] ?? 0, color[i + 1] ?? 0, color[i + 2] ?? 0];
    };
    const wood = pix(Math.floor(w * 0.08), under);
    const covered = pix(col, under);
    const woodLike = Math.abs(covered[0] - wood[0]) + Math.abs(covered[1] - wood[1]) + Math.abs(covered[2] - wood[2]) < 180;
    let top = 0;
    for (let y = 0; y < h; y++) if (alpha(col, y) > 0.4) { top = y; break; }
    const head1 = top + Math.floor((bottom - top) * 0.08);
    const head2 = top + Math.floor((bottom - top) * 0.28);
    let sr = 0, sg = 0, sb = 0, sn = 0;
    for (let y = head1; y < head2; y += 2) {
      for (let x = col - 18; x < col + 18; x += 2) {
        if (alpha(x, y) < 0.8) continue;
        const p = pix(x, y);
        sr += p[0]; sg += p[1]; sb += p[2]; sn++;
      }
    }
    const mr = sn ? sr / sn : 0;
    const mg = sn ? sg / sn : 0;
    const mb = sn ? sb / sn : 0;
    const seen = new Uint8Array(w * h);
    let parts = 0;
    const stack: number[] = [];
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const start = y * w + x;
        if (seen[start] || alpha(x, y) < 0.4) continue;
        let area = 0;
        stack.push(start);
        seen[start] = 1;
        while (stack.length) {
          const cur = stack.pop() ?? 0;
          area++;
          const cx = cur % w;
          const cy = (cur / w) | 0;
          const next = [cur - 2, cur + 2, cur - w * 2, cur + w * 2];
          for (const n of next) {
            if (n < 0 || n >= w * h || seen[n]) continue;
            const nx = n % w;
            const ny = (n / w) | 0;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            if (alpha(nx, ny) < 0.4) continue;
            seen[n] = 1;
            stack.push(n);
          }
        }
        if (area > 80) parts++;
      }
    }
    return {
      cut,
      bottom: bottom / h,
      occluded: occluded && woodLike,
      skinBlue: mb - mr,
      skinSpread: Math.max(mr, mg, mb) - Math.min(mr, mg, mb),
      parts,
      samples: sn,
    };
  }, DESK_EDGE);
  await page.click("[data-testid=view-matte]");
  if (!metrics) throw new Error("the frame could not be read");
  return { ...metrics, png: colorPng };
}
