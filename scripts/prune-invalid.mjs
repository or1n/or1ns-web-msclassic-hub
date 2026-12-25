// Counts impossible price rows (dry run by default). With --apply it removes them, after copying the database. Run only with the hub stopped.
// node scripts/prune-invalid.mjs --db <msclassic.db> [--history <history.json>] [--apply]
import { Database } from "node:sqlite";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pruneHistory, pruneInvalid } from "../lib/prune-invalid.mjs";
import { migrationBackup } from "../lib/backup.mjs";
import { applyPragmas } from "../lib/db.mjs";

const i = process.argv.indexOf("--db"), file = i > 0 ? process.argv[i + 1] : null, apply = process.argv.includes("--apply");
if (!file) { console.error("usage: node scripts/prune-invalid.mjs --db <msclassic.db> [--history <history.json>] [--apply]"); process.exit(2); }
const db = new Database(file, apply ? {} : { readOnly: true });
if (apply) { applyPragmas(db); console.log("backup: " + migrationBackup(db, join(dirname(file), "backups"), "prune-invalid").file); }
const report = pruneInvalid(db, { apply });
for (const [t, r] of Object.entries(report)) console.log(`${t}: ${r.rows} rows, ${r.bad} impossible ${JSON.stringify(r.reasons)}${apply ? `, ${r.removed} removed` : ""}`);
if (!apply) console.log("dry run: nothing was changed (add --apply to remove them)");
const h = process.argv.indexOf("--history"), histFile = h > 0 ? process.argv[h + 1] : null;
if (histFile) {
  const r = pruneHistory(JSON.parse(readFileSync(histFile, "utf8")));
  console.log(`NX history file: ${r.rows} rows, ${r.bad} impossible`);
  if (apply && r.bad) { copyFileSync(histFile, `${histFile}.before-prune`); writeFileSync(histFile, JSON.stringify(r.value)); console.log("removed; the old file is kept as .before-prune"); }
}
db.close();
