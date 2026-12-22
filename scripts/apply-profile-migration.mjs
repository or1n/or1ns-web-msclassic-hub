// T13: moves the owner's current data (profile "default") to a random profile id. NOT run by anything; the owner runs it by hand, hub stopped.
//   node scripts/apply-profile-migration.mjs                 dry run: prints what would move, changes nothing (opens the database read-only)
//   node scripts/apply-profile-migration.mjs --apply [--to <32 hex>]   backup (VACUUM INTO, backups/), re-key in one transaction, re-key prefs.json (a .bak copy first)
// After it: set MSC_PROFILE_MODE=cookie, restart the hub, open the apps once in your browser, then copy the msc_pid cookie value into --to on the NEXT run only if you want
// your existing browser to own the old data: the id printed here is the one to put in that cookie (DevTools > Application > Cookies, name msc_pid).
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as M40 from "../lib/migrations-pending/m40-profile-cookie.mjs";
import { newProfileId } from "../lib/profile-scope.mjs";
import { STORE } from "../lib/prefs-file.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), DB = join(HERE, "..", "data", "msclassic.db");
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ""; };
const apply = process.argv.includes("--apply"), to = arg("--to") || newProfileId();
if (!apply) {
  const db = new DatabaseSync(DB, { readOnly: true });
  console.log("dry run (nothing changed). Rows under profile 'default':", JSON.stringify(M40.plan(db)), "\nTarget id would be:", to);
  process.exit(0);
}
const db = new DatabaseSync(DB);
const backups = join(dirname(DB), "backups"); mkdirSync(backups, { recursive: true });
const file = join(backups, `before-${M40.NAME}-${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}.db`);
const r = M40.run(db, { to, backup: () => { db.prepare("VACUUM INTO ?").run(file); } });
console.log("database re-keyed:", JSON.stringify(r.moved), "backup:", file);
const prefs = join(STORE.dir, "prefs.json");
if (existsSync(prefs)) { copyFileSync(prefs, prefs + ".bak"); const k = M40.rekeyPrefs(JSON.parse(readFileSync(prefs, "utf8")), to); writeFileSync(prefs, JSON.stringify(k.prefs, null, 2) + "\n"); console.log("prefs.json keys moved:", k.moved, "(copy: prefs.json.bak)"); }
console.log("profile id:", to);
