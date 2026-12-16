import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sums = readFileSync(resolve(root, "SHA256SUMS"), "utf8");
let failed = 0;

for (const line of sums.trim().split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const [hex, rel] = line.trim().split(/\s+/);
  const buf = readFileSync(resolve(root, rel));
  const got = createHash("sha256").update(buf).digest("hex");
  if (got !== hex) {
    console.error(`pin mismatch ${rel}\n  expected ${hex}\n  got      ${got}`);
    failed++;
  }
}

const pairs = [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_module_internal.js",
  "vision_wasm_module_internal.wasm",
];
for (const name of pairs) {
  const vendored = resolve(root, "public/wasm", name);
  const packed = resolve(root, "node_modules/@mediapipe/tasks-vision/wasm", name);
  const a = createHash("sha256").update(readFileSync(vendored)).digest("hex");
  const b = createHash("sha256").update(readFileSync(packed)).digest("hex");
  if (a !== b) {
    console.error(`wasm drift ${name}: public/wasm does not match @mediapipe/tasks-vision@1.4.0`);
    failed++;
  }
}

if (failed) process.exit(1);
console.log(`pins ok (${sums.trim().split("\n").length} files)`);
