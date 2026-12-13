// Tries again every item that has no icon (also the ones marked "not found" by an older run), with per-item progress and a log in data/logs.
//   node scripts/icons-retry.mjs
import { Database } from "node:sqlite";
import { applyPragmas } from "../lib/db.mjs";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveIcons } from "../lib/icons.mjs";
const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
mkdirSync(join(DATA, "logs"), { recursive: true });
const log = join(DATA, "logs", `icons-retry-${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
const say = (s) => { const line = `${new Date().toLocaleTimeString()} ${s}`; console.log(line); appendFileSync(log, line + "\n"); };
const db = applyPragmas(new Database(join(DATA, "msclassic.db")));
db.exec("PRAGMA busy_timeout = 10000");
const ids = db.prepare("SELECT id FROM items WHERE icon_url IS NULL OR icon_url = ''").all().map((r) => r.id);
db.prepare("UPDATE items SET icon_source = NULL WHERE (icon_url IS NULL OR icon_url = '') AND icon_source LIKE 'missing:%'").run();
say(`Items without an icon: ${ids.length}`);
const t0 = Date.now();
const res = await resolveIcons(db, DATA, { ids, limit: ids.length, onItem: (p) => {
  const pct = Math.round((p.done / p.of) * 100), rate = p.done / Math.max(1, (Date.now() - t0) / 1000);
  say(`${pct}% ${p.done}/${p.of} ${p.name}: ${p.source || "not found"}  (found ${p.found}, ${rate.toFixed(1)}/s)`);
} });
say("Done: " + JSON.stringify(res));
say("Log: " + log);
