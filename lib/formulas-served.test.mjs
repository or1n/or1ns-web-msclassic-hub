import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FORMULAS_SERVED } from "./formulas-served.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");   // C:/code/web-apps
const SKIP = new Set(["node_modules", ".git", "vendor", "data", "tools", "scripts", "docs", "dist", "tests"]);
function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(join(dir, e.name), out); }
    else if (/\.(mjs|js|html)$/.test(e.name) && !/\.test\.mjs$/.test(e.name) && !dir.includes(join("hub", "formulas")) && !dir.includes(join("maple-watch", "formulas"))) out.push(join(dir, e.name));
  }
  return out;
}
test("pages import only the per-frame modules of /formulas/", () => {
  const bad = [];
  for (const top of ["msclassic/apps", "shared"]) {
    const dir = join(ROOT, top); if (!existsSync(dir)) continue;
    for (const f of walk(dir)) {
      if (f.includes(join("hub", "lib")) || /routes-[\w-]+\.mjs$/.test(f) || f.endsWith("server.mjs")) continue;   // server code imports ../formulas/ by relative path
      for (const m of readFileSync(f, "utf8").matchAll(/["'`]\/formulas\/([\w./-]+?)["'`]/g)) if (!FORMULAS_SERVED.has(m[1])) bad.push(`${f.slice(ROOT.length + 1)} -> /formulas/${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});
test("every served module exists", () => {
  for (const f of FORMULAS_SERVED) assert.ok(["maple-watch", "hub"].some((a) => existsSync(join(ROOT, "msclassic/apps", a, "formulas", f))), f);
});
test("everything a served module imports is served too (one missing file stops a whole worker)", () => {
  const missing = [];
  for (const name of FORMULAS_SERVED) {
    const file = name.endsWith(".mjs") && ["maple-watch", "hub"].map((a) => join(ROOT, "msclassic/apps", a, "formulas", name)).find((p) => existsSync(p));
    if (!file) continue;
    for (const [, dep] of readFileSync(file, "utf8").matchAll(/(?:from\s+|import\s+)["'`]\.\/([^"'`]+)["'`]/g)) if (!FORMULAS_SERVED.has(dep)) missing.push(`${name} -> ${dep}`);
  }
  assert.deepEqual(missing, []);
});
