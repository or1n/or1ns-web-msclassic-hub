// C4 dry run: what the canonical item identity (migration m24) would do to a database. Reads only; writes no database row and no item.
// Usage: node scripts/item-identity.mjs [--db path] [--all]      (default db: data/msclassic.db, opened read-only)
// Prints the summary; the full report goes to web-apps/data/logs/item-identity-<time>.json. --all prints every male/female and other ambiguous item.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { planIdentity, loadIdentityInputs } from "../lib/resolve-item.mjs";

const HUB = join(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: { db: { type: "string" }, all: { type: "boolean", default: false } } });
const file = values.db || join(HUB, "data", "msclassic.db");
const db = new DatabaseSync(file, { readOnly: true });
const { report } = planIdentity(db, loadIdentityInputs(dirname(file)));
db.close();
const logDir = join(HUB, "..", "..", "..", "data", "logs");
mkdirSync(logDir, { recursive: true });
const out = join(logDir, `item-identity-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(out, JSON.stringify(report, null, 1));
/** @type {Record<string, any>} */
const brief = { ...report };
if (!values.all) { brief.male_female_ambiguous = `${report.male_female_ambiguous.length} items (see the log file or --all)`; brief.other_ambiguous = `${report.other_ambiguous.length} shown in the log file`; brief.unresolved_sample = `${report.unresolved} items (sample in the log file)`; }
console.log(JSON.stringify(brief, null, 1).slice(0, 12000));
console.log(`dry run on ${file}: no writes. Full report: ${out}`);
