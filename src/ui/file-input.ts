import { SETS } from "../pipeline/sets.ts";

/**
 * `?input=` plays a video instead of the camera.
 * The page CSP only allows media from this origin, so a remote URL is refused
 * before a video element is pointed at it.
 */
export function fileInputUrl(href: string): string | null {
  let page: URL;
  try {
    page = new URL(href);
  } catch {
    return null;
  }
  if (!page.searchParams.has("input")) return null;
  const raw = page.searchParams.get("input")?.trim() ?? "";
  if (!raw) return null;
  let target: URL;
  try {
    target = new URL(raw, page);
  } catch {
    return null;
  }
  if (target.origin !== page.origin) return null;
  if (target.protocol !== "http:" && target.protocol !== "https:") return null;
  if (target.username || target.password) return null;
  return target.href;
}

/** `?offline=1` segments every frame and times the blend from the media clock. */
export function offlineRequested(href: string): boolean {
  try {
    return new URL(href).searchParams.get("offline") === "1";
  } catch {
    return false;
  }
}

const FRAMES = new Set(["close", "medium", "wide"]);

/** `?frame=close|medium|wide` picks the webcam distance. */
export function frameRequested(href: string): string | null {
  try {
    const value = new URL(href).searchParams.get("frame");
    if (!value || !FRAMES.has(value)) return null;
    return value;
  } catch {
    return null;
  }
}

/** `?desk=1` opts into the desk. The default is a chest-up frame. */
export function deskRequested(href: string): boolean {
  try {
    return new URL(href).searchParams.get("desk") === "1";
  } catch {
    return false;
  }
}

/** `?desk=0` keeps the chest-up webcam with no desk. */
export function deskDisabled(href: string): boolean {
  try {
    return new URL(href).searchParams.get("desk") === "0";
  } catch {
    return false;
  }
}

/** `?set=` selects a plate by id. An unknown id stays on the default set. */
export function setRequested(href: string): string | null {
  try {
    const value = new URL(href).searchParams.get("set");
    if (!value || !SETS.some((set) => set.id === value)) return null;
    return value;
  } catch {
    return null;
  }
}

const SEGMENTERS = new Set(["auto", "modnet", "mediapipe-selfie"]);

/** `?segmenter=` selects the same radios the page already has. */
export function segmenterRequested(href: string): string | null {
  try {
    const value = new URL(href).searchParams.get("segmenter");
    if (!value || !SEGMENTERS.has(value)) return null;
    return value;
  } catch {
    return null;
  }
}
