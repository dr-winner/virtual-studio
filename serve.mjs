import { createReadStream, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".tflite": "application/octet-stream",
  ".onnx": "application/octet-stream",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

/**
 * One `Range: bytes=` interval. Multipart ranges return null so the caller
 * sends the whole file. An interval past the end is unsatisfiable (416).
 * @param {string | undefined} header
 * @param {number} size
 * @returns {{ start: number, end: number } | { unsatisfiable: true } | null}
 */
export function parseByteRange(header, size) {
  if (typeof header !== "string" || size < 0) return null;
  const value = header.trim();
  if (!value.toLowerCase().startsWith("bytes=")) return null;
  const spec = value.slice(value.indexOf("=") + 1).trim();
  if (spec.includes(",")) return null;
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return null;
  const startStr = match[1] ?? "";
  const endStr = match[2] ?? "";
  if (startStr === "" && endStr === "") return null;
  if (startStr === "") {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    if (size === 0) return { unsatisfiable: true };
    const length = Math.min(suffix, size);
    return { start: size - length, end: size - 1 };
  }
  const start = Number(startStr);
  if (!Number.isFinite(start) || start < 0) return null;
  if (size === 0 || start >= size) return { unsatisfiable: true };
  const end = endStr === "" ? size - 1 : Number(endStr);
  if (!Number.isFinite(end) || end < start) return { unsatisfiable: true };
  return { start, end: Math.min(end, size - 1) };
}

/**
 * Static server for an export pack. Binds elsewhere; this only builds the handler.
 * @param {string} rootDir
 */
export function createStaticServer(rootDir) {
  const root = realpathSync(rootDir);
  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = join(root, rel === "" || rel.endsWith("/") ? `${rel}index.html` : rel);
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    let size = 0;
    try {
      const stat = statSync(file);
      if (!stat.isFile()) throw new Error("not a file");
      size = stat.size;
    } catch {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    const type = types[extname(file)] ?? "application/octet-stream";
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD", "accept-ranges": "bytes" });
      res.end();
      return;
    }
    const range = parseByteRange(req.headers.range, size);
    if (range && "unsatisfiable" in range) {
      res.writeHead(416, {
        "content-type": type,
        "content-range": `bytes */${size}`,
        "accept-ranges": "bytes",
      });
      res.end();
      return;
    }
    if (range && "start" in range) {
      const { start, end } = range;
      res.writeHead(206, {
        "content-type": type,
        "content-length": end - start + 1,
        "content-range": `bytes ${start}-${end}/${size}`,
        "accept-ranges": "bytes",
      });
      if (method === "HEAD") {
        res.end();
        return;
      }
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      "content-type": type,
      "content-length": size,
      "accept-ranges": "bytes",
    });
    if (method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  });
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  const root = fileURLToPath(new URL("./dist/", import.meta.url));
  const port = Number(process.env.PORT) || 4173;
  const server = createStaticServer(root);
  server.listen(port, "0.0.0.0");
  console.log(`serving ${root} on 0.0.0.0:${port}`);
}
