import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storeShared, hashOf } from "./blob-store.mjs";
import { saveCapture } from "../routes-extension.mjs";

test("the same text is stored once and every capture reads it as an ordinary file", async () => {
  const root = mkdtempSync(join(tmpdir(), "blob-")), blobs = join(root, "blobs");
  for (const d of ["a", "b", "c"]) mkdirSync(join(root, d));
  assert.equal(await storeShared(blobs, join(root, "a", "x.js"), "console.log(1)", "js"), "linked");
  await storeShared(blobs, join(root, "b", "y.js"), "console.log(1)", "js");
  await storeShared(blobs, join(root, "c", "z.js"), "console.log(2)", "js");
  assert.equal(readdirSync(blobs).length, 2, "two different texts, two blobs");
  assert.equal(readFileSync(join(root, "b", "y.js"), "utf8"), "console.log(1)");
  assert.equal(statSync(join(root, "a", "x.js")).ino, statSync(join(root, "b", "y.js")).ino, "the bytes are on disk once");
  assert.equal(statSync(join(root, "a", "x.js")).nlink, 3, "blob + two captures");
  assert.equal(hashOf("a").length, 64);
});

test("saveCapture keeps the same files and the same sources.json, but shares scripts between captures", async () => {
  const root = mkdtempSync(join(tmpdir(), "cap-"));
  const body = (url) => ({ site: "x.example", url, html: "<html></html>", text: "hi", sources: [{ url: "https://x.example/app.js", kind: "script", text: "var a=1;" }, { url: "https://x.example/app.css", kind: "style", text: "a{b:c}" }] });
  const d1 = await saveCapture(body("https://x.example/1"), root); await new Promise((r) => setTimeout(r, 5)); const d2 = await saveCapture(body("https://x.example/2"), root);
  assert.notEqual(d1, d2);
  for (const d of [d1, d2]) {
    const idx = JSON.parse(readFileSync(join(d, "sources.json"), "utf8"));
    assert.equal(idx.length, 2); for (const e of idx) assert.ok(readFileSync(join(d, e.file), "utf8").length > 0);
  }
  assert.equal(readdirSync(join(root, "research", "blobs")).length, 2, "one script and one style, not four files");
});
