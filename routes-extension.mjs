// Hub routes for the Chrome extension: its build number (auto reload) and page captures (learning the sites).
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";

const EXT_FILES = ["manifest.json", "background.js", "content.js", "inject.js"];

// Build number: a hash of the extension's files. When it changes, the extension reloads itself.
export async function extensionBuild(extDir) {
  const h = createHash("sha256");
  for (const name of EXT_FILES) {
    try {
      const s = await stat(join(extDir, name));
      const text = await readFile(join(extDir, name));
      h.update(name).update(String(s.size)).update(text);
    } catch { /* file missing: skipped, the build still changes when it returns */ }
  }
  const manifest = JSON.parse(await readFile(join(extDir, "manifest.json"), "utf8"));
  return { version: manifest.version, build: h.digest("hex").slice(0, 16), files: EXT_FILES };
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
  await writeFile(join(dir, "meta.json"), JSON.stringify(meta, null, 1), "utf8");
  return dir;
}

export { readdir };
