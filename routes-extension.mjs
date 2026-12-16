// Hub routes for the Chrome extension: its build number (auto reload) and page captures (learning the sites).
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { storeShared } from "./lib/blob-store.mjs";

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

// Saves one page capture: its HTML, the network calls the page made, and the scripts and styles it loaded.
// Stored under data/research/captures/<site>/<stamp>/ so every capture knows its page and its time.
export async function saveCapture(body, dataRoot) {
  const site = String(body.site || "unknown").replace(/[^a-z0-9.-]/gi, "-").slice(0, 40);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = join(dataRoot, "research", "captures", site, stamp);
  await mkdir(dir, { recursive: true });
  const meta = {
    captured_at: new Date().toISOString(),
    site: body.site || null,
    url: body.url || null,
    title: body.title || null,
    reason: body.reason || null,
    net_calls: Array.isArray(body.net) ? body.net.length : 0,
  };
  await writeFile(join(dir, "page.html"), String(body.html || ""), "utf8");
  await writeFile(join(dir, "net.json"), JSON.stringify(body.net || [], null, 1), "utf8");
  await writeFile(join(dir, "resources.json"), JSON.stringify(body.resources || [], null, 1), "utf8");
  // the page's own scripts and stylesheets (what the browser already downloaded), one file each, plus the visible text of the page
  const index = [];
  if (Array.isArray(body.sources) && body.sources.length) {
    const sdir = join(dir, "sources"); await mkdir(sdir, { recursive: true });
    let i = 0;
    for (const s of body.sources) {
      if (!s || typeof s.text !== "string") continue;
      const name = String(++i).padStart(2, "0") + "-" + String(s.url || "inline").replace("https://", "").replace("http://", "").replace(/[^a-z0-9.]+/gi, "-").slice(-80) + (s.kind === "style" ? ".css" : ".js");
      await storeShared(join(dataRoot, "research", "blobs"), join(sdir, name), s.text, s.kind === "style" ? "css" : "js");   // identical files across captures are stored once
      index.push({ file: "sources/" + name, url: s.url || null, kind: s.kind, bytes: s.text.length });
    }
    await writeFile(join(dir, "sources.json"), JSON.stringify(index, null, 1), "utf8");
  }
  if (typeof body.text === "string") await writeFile(join(dir, "page.txt"), body.text, "utf8");
  meta.sources = index.length;
  await writeFile(join(dir, "meta.json"), JSON.stringify(meta, null, 1), "utf8");
  return dir;
}

export { readdir };
