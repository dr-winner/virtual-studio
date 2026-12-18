import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createStaticServer, parseByteRange } from "../serve.mjs";

test("byte ranges cover a suffix, an open end, and a miss", () => {
  assert.deepEqual(parseByteRange("bytes=0-3", 10), { start: 0, end: 3 });
  assert.deepEqual(parseByteRange("bytes=4-", 10), { start: 4, end: 9 });
  assert.deepEqual(parseByteRange("bytes=-4", 10), { start: 6, end: 9 });
  assert.deepEqual(parseByteRange("bytes=0-99", 10), { start: 0, end: 9 });
  assert.deepEqual(parseByteRange("bytes=10-12", 10), { unsatisfiable: true });
  assert.equal(parseByteRange("bytes=0-1,2-3", 10), null);
  assert.equal(parseByteRange(undefined, 10), null);
});

test("the static server answers 206 and advertises byte ranges", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vs-range-"));
  const body = "abcdefghijklmnopqrstuvwxyz";
  writeFileSync(join(dir, "clip.mp4"), body);
  const server = createStaticServer(dir);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const full = await fetch(`${base}/clip.mp4`);
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("accept-ranges"), "bytes");
    assert.equal(await full.text(), body);

    const part = await fetch(`${base}/clip.mp4`, { headers: { range: "bytes=0-3" } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), `bytes 0-3/${body.length}`);
    assert.equal(part.headers.get("content-type"), "video/mp4");
    assert.equal(await part.text(), "abcd");

    const tail = await fetch(`${base}/clip.mp4`, { headers: { range: "bytes=-4" } });
    assert.equal(tail.status, 206);
    assert.equal(await tail.text(), "wxyz");

    const miss = await fetch(`${base}/clip.mp4`, { headers: { range: "bytes=40-50" } });
    assert.equal(miss.status, 416);
    assert.match(miss.headers.get("content-range") ?? "", /bytes \*\/26/);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
