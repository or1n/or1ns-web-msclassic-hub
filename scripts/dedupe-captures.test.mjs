import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dedupe } from "./dedupe-captures.mjs";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "dd-")), caps = join(root, "captures"), blobs = join(root, "blobs");
  for (const [stamp, files] of [["s1", { "01-app.js": "same", "02-b.css": "css1" }], ["s2", { "01-app.js": "same", "02-b.css": "css2" }], ["s3", { "01-x.js": "same" }]]) {
    const d = join(caps, "site.example", stamp, "sources"); mkdirSync(d, { recursive: true });
    for (const [n, t] of Object.entries(files)) writeFileSync(join(d, n), t);
  }
  return { caps, blobs };
}

test("a dry run counts the duplicates and changes nothing", async () => {
  const { caps, blobs } = fixture(); const r = await dedupe(caps, blobs);
  assert.deepEqual({ files: r.files, unique: r.unique, dup: r.duplicateFiles, saved: r.savedBytes, linked: r.linked }, { files: 5, unique: 3, dup: 2, saved: 8, linked: 0 });
  assert.notEqual(statSync(join(caps, "site.example", "s1", "sources", "01-app.js")).ino, statSync(join(caps, "site.example", "s2", "sources", "01-app.js")).ino);
});

test("apply makes the copies one file, every path still readable, and a second run finds nothing to do", async () => {
  const { caps, blobs } = fixture(); const r = await dedupe(caps, blobs, { apply: true });
  assert.equal(r.linked, 2);
  const a = join(caps, "site.example", "s1", "sources", "01-app.js"), b = join(caps, "site.example", "s2", "sources", "01-app.js"), c = join(caps, "site.example", "s3", "sources", "01-x.js");
  assert.equal(readFileSync(b, "utf8"), "same"); assert.equal(statSync(a).ino, statSync(b).ino); assert.equal(statSync(b).ino, statSync(c).ino);
  assert.equal(readFileSync(join(caps, "site.example", "s2", "sources", "02-b.css"), "utf8"), "css2", "different content is untouched");
  const again = await dedupe(caps, blobs, { apply: true }); assert.equal(again.linked, 0);
});
