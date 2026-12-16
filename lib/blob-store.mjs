// "No double data" for page captures. A site's scripts and style sheets are the same on every visit, but every capture used to write its own copy:
// 68 GB in 13 days, 51 GB of it identical .js and .css. Now a file is stored once, named by the hash of its content (research/blobs/<hash>.<ext>), and
// each capture's sources/ folder holds a HARD LINK to it. Every reader still finds an ordinary file at the same path; the disk holds the bytes once.
import { createHash } from "node:crypto";
import { copyFile, link, mkdir, rename, stat, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";

export const hashOf = (text) => createHash("sha256").update(text).digest("hex");

/**
 * Writes `text` to `target` through the blob store under `blobDir`. Returns "linked" (a shared copy was used or made), or "copied" when the file system cannot link.
 * @param {string} blobDir @param {string} target @param {string} text @param {string} [ext]
 */
export async function storeShared(blobDir, target, text, ext = "bin") {
  await mkdir(blobDir, { recursive: true });
  const blob = join(blobDir, `${hashOf(text)}.${ext}`);
  if (!(await stat(blob).then(() => true, () => false))) {
    const tmp = `${blob}.${process.pid}.tmp`;
    await writeFile(tmp, text, "utf8");
    await rename(tmp, blob).catch(async () => { await rm(tmp, { force: true }); });   // another request made it first: fine
  }
  try { await link(blob, target); return "linked"; }
  catch (e) {
    if (/** @type {any} */ (e)?.code === "EEXIST") { await rm(target, { force: true }); try { await link(blob, target); return "linked"; } catch { /* fall through */ } }
    await copyFile(blob, target); return "copied";
  }
}
