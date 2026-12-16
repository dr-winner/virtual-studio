import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (path.endsWith(".ts") || path.endsWith(".css") || path.endsWith(".html")) out.push(path);
  }
  return out;
}

const src = files("src");
const pipeline = src.filter((path) => path.includes("/pipeline/") || path.includes("\\pipeline\\"));

function text(path: string): string {
  return readFileSync(path, "utf8");
}

test("raw camera, captureStream, and recorders stay in their modules", () => {
  const hits = (needle: string, allowed: string[]) =>
    src.filter((path) => text(path).includes(needle) && !allowed.some((name) => path.endsWith(name)));

  assert.deepEqual(hits("getUserMedia", ["capture.ts"]), []);
  assert.deepEqual(hits("captureStream", ["output.ts"]), []);
  assert.deepEqual(hits("MediaRecorder", ["output.ts"]), []);
  assert.deepEqual(hits("createElement(\"video\")", ["capture.ts"]), []);
  assert.deepEqual(hits("appendChild", []), []);
  assert.deepEqual(hits("localStorage", []), []);
  assert.deepEqual(hits("indexedDB", []), []);
  assert.deepEqual(hits("googleapis", []), []);
  assert.deepEqual(hits("unpkg", []), []);
  assert.deepEqual(hits("jsdelivr", []), []);
  assert.deepEqual(
    pipeline.filter((path) => text(path).includes("document.") && !path.endsWith("capture.ts")),
    [],
  );
});

test("outbound recording is wired only to the program canvas", () => {
  const output = text("src/pipeline/output.ts");
  assert.match(output, /canvas\.captureStream/);
  assert.match(output, /new MediaRecorder\(stream/);
  assert.doesNotMatch(output, /getUserMedia|srcObject/);
  const pipeline = text("src/pipeline/pipeline.ts");
  assert.match(pipeline, /displayFor/);
  assert.doesNotMatch(pipeline, /drawImage|captureStream|getUserMedia/);
});

test("banned matting stacks are not referenced", () => {
  const blob = src.map((path) => text(path)).join("\n").toLowerCase();
  for (const banned of ["robustvideomatting", "ultralytics", "matanyone", "videomama"]) {
    assert.equal(blob.includes(banned), false, banned);
  }
});
