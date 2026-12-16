/**
 * Refuse any request that leaves this origin. The vision task bundle posts
 * usage counters to a Google log host; that is analytics, so it is blocked.
 * Blob and data URLs stay allowed because wasm workers use them locally.
 */

function allowed(raw: string): boolean {
  if (raw.startsWith("blob:") || raw.startsWith("data:")) return true;
  try {
    const url = new URL(raw, window.location.href);
    if (url.protocol === "blob:" || url.protocol === "data:") return true;
    return url.origin === window.location.origin;
  } catch {
    return false;
  }
}

const nativeFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!allowed(raw)) return Promise.reject(new TypeError("Blocked outbound request"));
  return nativeFetch(input, init);
};

const nativeOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method: string, url: string | URL, async?: boolean, username?: string | null, password?: string | null) {
  if (!allowed(String(url))) throw new DOMException("Blocked outbound request", "SecurityError");
  return nativeOpen.call(this, method, url, async ?? true, username, password);
};

const nativeBeacon = navigator.sendBeacon.bind(navigator);
navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
  if (!allowed(String(url))) return false;
  return nativeBeacon(url, data);
};
