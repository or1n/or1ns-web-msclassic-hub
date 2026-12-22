// T14: rebuilds the summary table rollup_item_day from the facts (sales, listings). Facts are never changed.
//   node scripts/rebuild-rollups.mjs [--db <file>]   rebuilds, prints the row count and the digest; run it twice: the digest must be the same
//   node scripts/rebuild-rollups.mjs --check         compares the stored summary with a fresh computation and says whether they are identical (changes nothing)
// Needs the m41 migration (rollup_item_day). Run it against a copy (data/backups) unless the hub is stopped.
import { DatabaseSync } from "node:sqlite";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { applyPragmas } from "../lib/db.mjs";
import { rebuildRollups, rollupDigest, computeRollups, ROLLUP_COLS } from "../lib/facts.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), i = process.argv.indexOf("--db");
const file = i > 0 ? process.argv[i + 1] : join(HERE, "..", "data", "msclassic.db");
const db = applyPragmas(new DatabaseSync(file));   // the same settings as the hub (busy_timeout, foreign_keys, WAL), so a run beside the hub waits instead of failing
if (process.argv.includes("--check")) {
  const fresh = computeRollups(db), stored = db.prepare("SELECT item_id, day, sales, volume, sold_low, sold_median, sold_high, listings_seen, listed_low, listed_median FROM rollup_item_day ORDER BY item_id, day").all();
  const same = JSON.stringify(fresh) === JSON.stringify(stored.map((r) => Object.fromEntries(ROLLUP_COLS.map((k) => [k, r[k]]))));
  console.log(same ? `identical (${stored.length} rows)` : `DIFFERENT: stored ${stored.length} rows, facts give ${fresh.length}`); process.exit(same ? 0 : 1);
}
const t = Date.now(), n = rebuildRollups(db);
console.log(`rebuilt ${n} rows in ${Date.now() - t} ms; digest ${rollupDigest(db)}`);
