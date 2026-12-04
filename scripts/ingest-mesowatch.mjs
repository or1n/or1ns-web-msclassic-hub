import { DatabaseSync } from "node:sqlite";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ingestMesoWatch } from "../lib/ingest-mesowatch.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "data");
const db = new DatabaseSync(join(ROOT, "msclassic.db"));
console.log(ingestMesoWatch(db, ROOT));
