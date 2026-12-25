// Fills items.job where it is empty, from the saved meowdb item cards (requirements.job), matched by name.
//   node scripts/fill-jobs.mjs
import { Database } from "node:sqlite";
import { applyPragmas } from "../lib/db.mjs";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { guardLiveDb } from "./live-db-guard.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(ROOT, "data", "reference", "meowdb");
const key = (s) => String(s || "").toLowerCase().replace(/\s*\((alt|old|new|event)\)$/i, "").replace(/\s+/g, " ").trim();
const jobOf = new Map();
for (const f of readdirSync(DIR).filter((x) => /^item-\d+\.json$/.test(x))) {
  try { const c = JSON.parse(readFileSync(join(DIR, f), "utf8")); const j = c.requirements?.job; if (c.name && j) jobOf.set(key(c.name), /common|all|any|beginner/i.test(j) ? "Any" : j.split(/[\s,/]+/)[0]); } catch { /* skip */ }
}
await guardLiveDb(join(ROOT, "data"));
const db = applyPragmas(new Database(join(ROOT, "data", "msclassic.db")));
const rows = db.prepare("SELECT id, name FROM items WHERE job IS NULL").all();
const up = db.prepare("UPDATE items SET job = ? WHERE id = ?");
let n = 0;
for (const r of rows) { const j = jobOf.get(key(r.name)); if (j) { up.run(j, r.id); n++; console.log(`${r.name}: ${j}`); } }
console.log(`${n} of ${rows.length} items without a job filled from ${jobOf.size} cards`);
