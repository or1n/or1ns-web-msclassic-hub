import { createHash } from "node:crypto";
// A small in-memory memo for slow read-only answers: one build per key until the TTL ends or the data-version key changes.
// The ETag is made from the content (volatile fields such as "generated at" are dropped first), so a rebuild with the same data still answers 304.
// An answer is { value, text, pre } where pre = { tag, gz } is what makeSend's last argument takes (the gzip is made once).

/** Removes top-level keys from a copy of the value before it is hashed. */
function stable(value, volatile) {
  if (!volatile.length || !value || typeof value !== "object" || Array.isArray(value)) return value;
  const o = { ...value };
  for (const k of volatile) delete o[k];
  return o;
}

export function createMemo({ now = () => Date.now(), max = 500 } = {}) {
  const store = new Map();   // key -> { at, ver, entry } ; pending builds are shared
  const pending = new Map();

  /**
   * @param {string} key
   * @param {{ ttl?: number, version?: () => string | number, volatile?: string[], refresh?: boolean }} opts
   * @param {() => any} build  runs only when there is no fresh answer
   */
  function get(key, { ttl = 600000, version = null, volatile = [], refresh = false } = {}, build) {
    const ver = version ? String(version()) : "";
    const hit = store.get(key);
    if (hit && !refresh && hit.ver === ver && now() - hit.at < ttl) { store.delete(key); store.set(key, hit); return hit.entry; }   // used last = dropped last
    const value = build();
    const text = JSON.stringify(value);
    const tag = `"${createHash("sha1").update(JSON.stringify(stable(value, volatile))).digest("base64url")}"`;
    // the same content keeps the same entry (and its gzip), only the age is renewed
    const entry = hit && hit.entry.pre.tag === tag ? hit.entry : { value, text, pre: { tag, gz: null } };
    store.delete(key); store.set(key, { at: now(), ver, entry });
    while (store.size > max) store.delete(store.keys().next().value);   // keys may hold caller text: the oldest goes
    return entry;
  }

  /** Same, for a build that returns a promise; two callers at once share one build. */
  async function getAsync(key, opts = {}, build) {
    const ver = opts.version ? String(opts.version()) : "";
    const hit = store.get(key);
    if (hit && !opts.refresh && hit.ver === ver && now() - hit.at < (opts.ttl ?? 600000)) return hit.entry;
    if (pending.has(key)) return pending.get(key);
    const p = (async () => { try { const value = await build(); return get(key, { ...opts, refresh: true }, () => value); } finally { pending.delete(key); } })();
    pending.set(key, p);
    return p;
  }
  const background = new Map();   // key -> true while a background rebuild runs
  const failedAt = new Map();

  /**
   * C8: stale-while-revalidate. Cold (nothing stored) or an explicit refresh: builds with the sync builder, as get does.
   * Otherwise it always answers at once with what is stored; when that has expired, one background rebuild (buildAsync, e.g. in a worker thread) is started
   * and replaces it when done. A failed rebuild keeps the old answer and is tried again after retryMs.
   * @param {string} key @param {{ ttl?: number, version?: () => string | number, volatile?: string[], refresh?: boolean }} opts
   * @param {() => any} buildSync @param {() => Promise<any>} buildAsync @param {{ onError?: (e: Error) => void, retryMs?: number }} [o]
   */
  function getSwr(key, opts, buildSync, buildAsync, { onError = undefined, retryMs = 30000 } = {}) {
    const hit = store.get(key);
    if (!hit || opts.refresh) return get(key, opts, buildSync);
    const ver = opts.version ? String(opts.version()) : "";
    const fresh = hit.ver === ver && now() - hit.at < (opts.ttl ?? 600000);
    if (!fresh && !background.has(key) && now() - (failedAt.get(key) ?? -Infinity) >= retryMs) {
      background.set(key, true);
      Promise.resolve().then(buildAsync).then((value) => { failedAt.delete(key); get(key, { ...opts, refresh: true }, () => value); },
        (e) => { failedAt.set(key, now()); onError?.(e); }).finally(() => background.delete(key));
    }
    return hit.entry;
  }
  return { get, getAsync, getSwr, rebuilding: (/** @type {string} */ key) => background.has(key), clear: (key) => (key ? store.delete(key) : store.clear()), size: () => store.size };
}

/** The one memo the hub's routes share. */
export const memo = createMemo();
