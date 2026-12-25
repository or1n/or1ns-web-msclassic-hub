// For scripts that write the live database: refuse while the hub answers, then take a snapshot first (data/backups/pre-script, newest 3).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Database } from "node:sqlite";
import { snapshot } from "../lib/backup.mjs";
import { suitePort, suiteHost } from "../../../../shared/node/suites.mjs";

export async function guardLiveDb(dataDir, { port = Number(process.env.PORT) || suitePort("msclassic"), host = suiteHost() } = {}) {
  let up = false;
  try { up = (await fetch(`http://${host}:${port}/health`, { signal: AbortSignal.timeout(2000) })).ok; } catch { /* nothing is listening */ }
  if (up) { console.error("The hub is running: stop it first, then run this script again."); process.exit(1); }
  const live = join(dataDir, "msclassic.db");
  if (!existsSync(live)) return;
  const db = new Database(live, { readOnly: true });
  try { snapshot(db, join(dataDir, "backups", "pre-script")); } finally { db.close(); }
}
