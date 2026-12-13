// Link audit of the hub database. Read-only by default; --fix backs up the database, then repairs the safe cases.
// Usage: node scripts/db-audit.mjs [--fix] [--db path]   Log: web-apps/data/logs/db-audit-<time>.log
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, appendFileSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { auditLinks, fixLinks } from "../lib/db-audit.mjs";

const HUB = join(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: { fix: { type: "boolean", default: false }, db: { type: "string" } } });
const file = values.db || join(HUB, "data", "msclassic.db");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const logDir = join(HUB, "..", "..", "..", "data", "logs");
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, `db-audit-${stamp}.log`);
const log = (s) => { const line = `[${new Date().toISOString()}] ${s}`; console.log(line); appendFileSync(logFile, `${line}\n`); };

log(`audit ${file}${values.fix ? " (fix)" : ""}`);
if (values.fix) {
  const backupDir = join(dirname(file), "backups");
  mkdirSync(backupDir, { recursive: true });
  const bak = join(backupDir, `msclassic-before-db-audit-${stamp}.db`);
  const src = new DatabaseSync(file);
  src.exec(`VACUUM INTO '${bak.replaceAll("'", "''")}'`);
  src.close();
  log(`backup ${bak}`);
}
const db = new DatabaseSync(file, { readOnly: !values.fix });
const before = auditLinks(db);
log(`before: ${JSON.stringify(before, null, 1)}`);
if (values.fix) {
  log(`fixed: ${JSON.stringify(fixLinks(db))}`);
  const after = auditLinks(db);
  log(`after: problems ${after.problems} ${JSON.stringify(after, null, 1)}`);
}
db.close();
log(`problems ${before.problems}; log ${logFile}`);
process.exitCode = before.problems && !values.fix ? 1 : 0;
