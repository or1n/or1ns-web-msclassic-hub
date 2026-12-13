import { Database } from "node:sqlite";
import { applyPragmas } from "../lib/db.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseItemIndex, applyItemIndex } from "../lib/item-index.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const f = join(ROOT, "reference", "meowdb.com", "pages", "item-db-all.json");
if (!existsSync(f)) { console.log("no capture of meowdb.com/msclassic/item-db/all yet: open that page with the extension on"); process.exit(0); }
const rows = parseItemIndex(JSON.parse(readFileSync(f, "utf8")).visible_text);
writeFileSync(join(ROOT, "reference", "meowdb-item-index.json"), JSON.stringify(rows));
console.log(rows.length, "items;", applyItemIndex(applyPragmas(new Database(join(ROOT, "msclassic.db"))), rows), "filed into the hub");
