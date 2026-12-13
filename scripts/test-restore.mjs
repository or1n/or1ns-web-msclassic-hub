// Proves the newest backup can be restored (B5): copies it to a temporary file, runs integrity_check, foreign_key_check
// and row counts, and records the result in data/logs/restore-check.json (the roadmap wants a pass less than 7 days old).
//   node scripts/test-restore.mjs            the newest auto snapshot in data/backups
//   node scripts/test-restore.mjs <file.db>  a given backup
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { autoSnapshots, checkRestore } from "../lib/backup.mjs";

const HUB = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2] || autoSnapshots(join(HUB, "data", "backups"))[0]?.file;
if (!file) { console.error("no backup found in data/backups (the hub makes one 2 minutes after it starts)"); process.exit(1); }
console.log(`checking ${file} ...`);
const r = checkRestore(file);
const logs = join(HUB, "..", "..", "..", "data", "logs");
mkdirSync(logs, { recursive: true });
writeFileSync(join(logs, "restore-check.json"), JSON.stringify({ ...r, at: new Date().toISOString() }, null, 2) + "\n");
const total = Object.values(r.rows).reduce((a, b) => a + b, 0);
console.log(`${r.ok ? "ok" : "FAILED"}: integrity ${r.integrity}, foreign-key problems ${r.foreignKeyProblems}, ${Object.keys(r.rows).length} tables, ${total} rows, ${r.ms} ms`);
process.exit(r.ok ? 0 : 1);
