// Hub routes for the Chrome extension: its build number (auto reload) (the extension posts specific fields to the hub; the hub saves no page captures).
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// Every file of the extension counts, so splitting the code into modules (src/...) still reloads it.
async function walk(dir, base = "") {
  const out = [];
  for (const e of await readdir(join(dir, base), { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "tests") continue;
    const rel = base ? base + "/" + e.name : e.name;
    if (e.isDirectory()) out.push(...await walk(dir, rel));
    else out.push(rel);
  }
  return out;
}

// Build number: a hash of the extension's files. When it changes, the extension reloads itself.
export async function extensionBuild(extDir) {
  const files = (await walk(extDir)).sort();
  const h = createHash("sha256");
  for (const name of files) {
    try { h.update(name).update(await readFile(join(extDir, name))); } catch { /* file removed meanwhile */ }
  }
  const manifest = JSON.parse(await readFile(join(extDir, "manifest.json"), "utf8"));
  return { version: manifest.version, build: h.digest("hex").slice(0, 16), files };
}

