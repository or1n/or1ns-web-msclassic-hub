// Server-side knowledge-base cache for the Sin Builder maths (ROADMAP B9): the page sends the hash of its knowledge base; the hub keeps the
// parsed copy and the page uploads the base only when the hub says it has none (a miss), so a slider drag sends a few hundred bytes.
import { createHash } from "node:crypto";

const MAX = 4;
/** @type {Map<string, any>} */
const store = new Map();
export const kbHashOf = (kb) => createHash("sha256").update(JSON.stringify(kb)).digest("hex");

/** The cached base for a hash, or null (and the entry becomes the newest). */
export function kbGet(hash) {
  const kb = store.get(hash);
  if (!kb) return null;
  store.delete(hash); store.set(hash, kb);
  return kb;
}
/** Keep a base the page uploaded. The hash must be the hash of that base (the page cannot park a base under another's name). */
export function kbPut(hash, kb) {
  if (kbHashOf(kb) !== hash) return false;
  store.set(hash, kb);
  while (store.size > MAX) store.delete(store.keys().next().value);
  return true;
}
export const kbCacheSize = () => store.size;
export const kbCacheClear = () => store.clear();
