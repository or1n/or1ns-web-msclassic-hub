// Finds identical script and style files across saved page captures and (with --apply) turns the extra copies into hard links to one shared file in
// research/blobs, the same layout new captures use (lib/blob-store.mjs). Nothing is deleted from the reader's point of view: every path stays and has the same content.
//   node scripts/dedupe-captures.mjs            dry run: counts what would be saved, changes nothing
//   node scripts/dedupe-captures.mjs --apply    does it (safe to stop and run again)
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readdirSync, statSync, linkSync, renameSync, rmSync, mkdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const hashFile = (f) => new Promise((ok, fail) => { const h = createHash("sha256"); createReadStream(f).on("data", (c) => h.update(c)).on("end", () => ok(h.digest("hex"))).on("error", fail); });

/** Every file in <capturesRoot>/<site>/<stamp>/sources/ */
export function* sourceFiles(capturesRoot) {
  for (const site of readdirSync(capturesRoot)) {
    const sd = join(capturesRoot, site); let stamps = []; try { stamps = readdirSync(sd); } catch { continue; }
    for (const stamp of stamps) { const s = join(sd, stamp, "sources"); if (!existsSync(s)) continue; for (const name of readdirSync(s)) yield join(s, name); }
  }
}

/** @param {string} capturesRoot @param {string} blobDir @param {{ apply?: boolean, onProgress?: (p: { files: number, duplicateFiles: number, savedBytes: number }) => void }} [o]
 * @returns {Promise<{ files: number, unique: number, duplicateFiles: number, savedBytes: number, linked: number }>} */
export async function dedupe(capturesRoot, blobDir, { apply = false, onProgress = () => {} } = {}) {
  const seen = new Map();   // hash -> { size, ino } of the first file with that content
  let files = 0, duplicateFiles = 0, savedBytes = 0, linked = 0;
  if (apply) mkdirSync(blobDir, { recursive: true });
  for (const f of sourceFiles(capturesRoot)) {
    const st = statSync(f); files++;
    const h = await hashFile(f);
    const ext = extname(f).slice(1) || "bin", blob = join(blobDir, `${h}.${ext}`), known = seen.get(h);
    if (known === undefined) {
      seen.set(h, { size: st.size, ino: st.ino });
      if (apply && !existsSync(blob)) linkSync(f, blob);                              // the first copy becomes the shared one (same bytes, one more name)
    }
    const shared = known !== undefined ? known.ino : st.ino;
    if (known !== undefined || (apply && existsSync(blob) && statSync(blob).ino !== st.ino)) {
      if (st.ino !== shared || (apply && statSync(blob).ino !== st.ino)) {
        duplicateFiles++; savedBytes += st.size;
        if (apply) { const tmp = f + ".link"; linkSync(blob, tmp); renameSync(tmp, f); linked++; }
      }
    }
    if (files % 5000 === 0) onProgress({ files, duplicateFiles, savedBytes });
  }
  return { files, unique: seen.size, duplicateFiles, savedBytes, linked };
}

if (process.argv[1] && fileURLToPath(import.meta.url).replace(/\\/g, "/").endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const { setPriority, constants } = await import("node:os"); try { setPriority(constants.priority.PRIORITY_LOW); } catch { /* keep the normal priority */ }   // the live hub keeps its share of the disk and CPU
  const hub = fileURLToPath(new URL("..", import.meta.url)), apply = process.argv.includes("--apply");
  const r = await dedupe(join(hub, "data", "research", "captures"), join(hub, "data", "research", "blobs"), { apply, onProgress: (p) => console.log(`... ${p.files} files, ${p.duplicateFiles} duplicates, ${(p.savedBytes / 1e9).toFixed(1)} GB`) });
  console.log(`${apply ? "linked" : "would link"} ${apply ? r.linked : r.duplicateFiles} of ${r.files} files (${r.unique} different); ${(r.savedBytes / 1e9).toFixed(1)} GB ${apply ? "saved" : "would be saved"}.`);
}
