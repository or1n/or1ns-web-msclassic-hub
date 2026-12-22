// Proves the newest backup can be restored (B5): copies it to a temporary file, runs integrity_check, foreign_key_check
// and row counts, and records the result in data/logs/restore-check.json (the roadmap wants a pass less than 7 days old).
//   node scripts/test-restore.mjs                        the newest auto snapshot in data/backups
//   node scripts/test-restore.mjs <file.db>              a given backup
//   node scripts/test-restore.mjs <file.db> --out <json> write the result there instead (used by the test, which never touches a real backup)
// Exit code 0 only when the copy is intact. The check runs on a COPY in the temp folder; the backup itself is only read.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { autoSnapshots, recordRestoreCheck } from "../lib/backup.mjs";

const HUB = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2), oi = args.indexOf("--out");
const out = oi >= 0 ? args[oi + 1] : join(HUB, "data", "logs", "restore-check.json");   // the same file the hub writes and the doctor reads
const given = args.find((a, i) => !a.startsWith("--") && i !== oi + 1);
const file = given || autoSnapshots(join(HUB, "data", "backups"))[0]?.file;
if (!file) { console.error("no backup found in data/backups (the hub makes one 2 minutes after it starts)"); process.exit(1); }
console.log(`checking ${file} ...`);
const r = recordRestoreCheck(file, out);
const total = Object.values(r.rows || {}).reduce((a, b) => a + b, 0);
console.log(`${r.ok ? "ok" : "FAILED"}: integrity ${r.integrity}, foreign-key problems ${r.foreignKeyProblems}, ${Object.keys(r.rows || {}).length} tables, ${total} rows, ${r.ms} ms`);
process.exit(r.ok ? 0 : 1);
