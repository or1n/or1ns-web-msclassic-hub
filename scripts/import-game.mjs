#!/usr/bin/env node
// Imports the game client data (data/game/*.json) into the hub database and links every hub item to it.
//   node scripts/import-game.mjs            import when the files are newer than the last import, then link
//   node scripts/import-game.mjs --force    import again in any case
//   node scripts/import-game.mjs --report   also print every merged, ambiguous and skipped item
// The hub does the same at start (server.mjs). Make a backup first: data/backups/ (lib/backup.mjs snapshot).
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../lib/db.mjs";
import { importGameIfNewer, gameMeta } from "../lib/game-import.mjs";
import { linkGame } from "../lib/game-link.mjs";
import { fixGameIds } from "../lib/game-ids.mjs";

const HERE = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA = join(HERE, "data");
const force = process.argv.includes("--force"), report = process.argv.includes("--report");
const db = openDb(process.env.HUB_DB || join(DATA, "msclassic.db"));
try {
  const t0 = Date.now();
  const counts = importGameIfNewer(db, join(DATA, "game"), { force, iconDir: join(DATA, "icons", "game") });
  console.log(counts ? `[game] imported: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}` : "[game] up to date (use --force to import again)");
  const meta = gameMeta(db);
  if (meta) console.log(`[game] client v${meta.client_version}, extracted ${meta.extracted_at}, imported ${meta.imported_at}`);
  const r = linkGame(db, { fixGameIds, dataDir: DATA });
  console.log(`[game] duplicates merged ${r.merged.merged.length}, ambiguous ${r.merged.ambiguous.length}; hub items created ${r.created.created} (${r.created.offset} with an offset id), skipped ${r.created.skipped.length}`);
  console.log(`[game] game ids: ${r.fix?.set ?? "?"} set, ${r.fix?.changed ?? 0} corrected, ${r.fix?.cleared ?? 0} cleared, ${r.fix?.conflicts ?? 0} conflicts; item_stats linked ${r.stats.linked}, unlinked ${r.stats.unlinked}`);
  console.log(`[game] unique game id per item: ${r.guards.unique ? "yes" : "no (" + r.guards.why + ")"}; orphans ${JSON.stringify(r.orphans)}`);
  if (report) console.log(JSON.stringify({ merged: r.merged, skipped: r.created.skipped }, null, 1));
  console.log(`[game] done in ${Date.now() - t0} ms`);
} finally { db.close(); }
