import { Database } from "node:sqlite";
import { applyPragmas } from "../lib/db.mjs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ingestMesoWatch } from "../lib/ingest-mesowatch.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const db = applyPragmas(new Database(join(ROOT, "msclassic.db")));
console.log(ingestMesoWatch(db, ROOT));
