// Builds readable reference data from every saved page capture. Usage: node scripts/build-reference.mjs
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReference } from "../lib/reference.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "data");
console.log(buildReference(ROOT).join("\n"));
