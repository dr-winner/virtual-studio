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
