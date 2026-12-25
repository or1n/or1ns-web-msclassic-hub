// Keeps the hub honest about the game files: which items the sites showed that the game files do not have (refused, remembered here),
// whether the game on this PC changed since the last extract, and a button that runs the extract again and reports what is new, edited or gone.
// The game folder is only ever STAT-ed (names, sizes, times); the extract itself (tools/wz) is the one place that reads it.
import { readdirSync, statSync, readFileSync, writeFileSync, renameSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { nameKey, isJunkName, setAliasKeys } from "./item-cleanup.mjs";
import { readVersioned, writeVersioned } from "../../../../shared/node/versioned-json.mjs";

/** Where the game's data folder is (env MSC_GAME_DIR wins; the same default the extract tool uses). */
export const GAME_DIR = process.env.MSC_GAME_DIR || "C:/Nexon/Library/maplestorycw/appdata/Data";

/** @type {Map<string, { id: number | null, name: string, at: string, n: number }>} what the sites showed that the game files lack */
const refused = new Map();
let refusedFile = null, saveT = null;
const keyOf = nameKey;

/** Remember a refused item (called by the item writer). */
export function noteRefused(item) {
  const name = String(item?.name ?? "").slice(0, 120); if (!name) return;
  const k = keyOf(name), old = refused.get(k);
  refused.set(k, { id: Number.isInteger(Number(item?.id)) ? Number(item.id) : null, name: old?.name ?? name, at: new Date().toISOString(), n: (old?.n || 0) + 1 });
  if (refused.size > 500) refused.delete(refused.keys().next().value);
  if (refusedFile) { clearTimeout(saveT); saveT = setTimeout(() => { try { writeFileSync(refusedFile + ".tmp", JSON.stringify([...refused])); renameSync(refusedFile + ".tmp", refusedFile); } catch { /* next time */ } }, 2000); }
}
/** Where to keep the list (read back now). */
export function useRefusedFile(file) { refusedFile = file; try { for (const [k, v] of JSON.parse(readFileSync(file, "utf8"))) refused.set(k, v); } catch { /* none yet */ } }
/** The list, without names the game files have by now (after a new extract). @param {Set<string> | null} gameNames keys as in item-cleanup's gameNameSet */
export function refusedList(gameNames) {
  if (gameNames) for (const k of [...refused.keys()]) if (gameNames.has(k)) refused.delete(k);
  return [...refused.values()].sort((a, b) => b.at.localeCompare(a.at));
}
/** Stop listing these names (they were sorted into the ignored store). */
export function forgetRefused(keys) { for (const k of keys) refused.delete(k); }
/**
 * Sorts refused names. Pure. A name that is not an item (a menu word, an unnamed row) is "not-item"; when the game files are up to date
 * (nothing changed since the last extract) every other name is "not-in-game" (sites list it, the client has no such item: Global-only, removed
 * or never released); when the game changed since the extract the rest are "pending": they may simply be newer than the extract.
 * @param {{ name: string }[]} list
 * @param {{ updateAvailable: boolean, extractedAt: string | null }} ctx
 * @param {Record<string, any>} known decisions already stored (by name key)
 */
export function classifyRefused(list, { updateAvailable, extractedAt }, known = {}) {
  const pending = [], ignored = new Map(), at = new Date().toISOString();
  for (const r of list) {
    const k = keyOf(r.name);
    if (known[k]) { ignored.set(k, known[k]); continue; }
    if (isJunkName(r.name)) { ignored.set(k, { name: r.name, class: "not-item", reason: "not an item: a menu word or an unnamed game row that a page scan took for one", by: "auto", at }); continue; }
    if (!updateAvailable && extractedAt) { ignored.set(k, { name: r.name, class: "not-in-game", reason: `the sites list it but the game files extracted on ${String(extractedAt).slice(0, 10)} have no such item (Global-only, removed or never released)`, by: "auto", at }); continue; }
    pending.push(r);
  }
  return { pending, ignored };
}
export function clearRefused() { refused.clear(); if (refusedFile) { try { writeFileSync(refusedFile, "[]"); } catch { /* fine */ } } }

/** A short fingerprint of the game folder: every file's name, size and time (two levels deep), hashed. Never reads a file's content. */
export function fingerprint(dir = GAME_DIR) {
  const h = createHash("sha256"); let files = 0, newest = 0;
  const walk = (d, depth) => {
    let names; try { names = readdirSync(d).sort(); } catch { return; }
    for (const n of names) {
      let st; try { st = statSync(join(d, n)); } catch { continue; }
      if (st.isDirectory()) { if (depth < 2) walk(join(d, n), depth + 1); continue; }
      files++; newest = Math.max(newest, st.mtimeMs); h.update(`${n}|${st.size}|${Math.round(st.mtimeMs)}\n`);
    }
  };
  walk(dir, 0);
  return files ? { hash: h.digest("hex").slice(0, 16), files, newest: new Date(newest).toISOString() } : null;
}

/** New, edited and removed game items between two extracts (arrays of { id, name, ... }). Lists are capped. */
export function diffGame(prev, next, cap = 300) {
  const a = new Map((prev || []).map((x) => [x.id, x])), b = new Map((next || []).map((x) => [x.id, x]));
  const added = [], removed = [], changed = [];
  for (const [id, x] of b) { const o = a.get(id); if (!o) added.push({ id, name: x.name ?? null }); else if (JSON.stringify(o) !== JSON.stringify(x)) changed.push({ id, name: x.name ?? o.name ?? null, fields: Object.keys({ ...o, ...x }).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(x[k])).slice(0, 8) }); }
  for (const [id, o] of a) if (!b.has(id)) removed.push({ id, name: o.name ?? null });
  return { counts: { added: added.length, changed: changed.length, removed: removed.length }, added: added.slice(0, cap), changed: changed.slice(0, cap), removed: removed.slice(0, cap) };
}

const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };

/**
 * @param {{ DATA: string, hubDir: string, afterExtract: () => void, gameDir?: string, log?: (m: string) => void }} o
 */
export function createGameWatch({ DATA, hubDir, afterExtract, gameDir = GAME_DIR, log = () => {} }) {
  const gdir = join(DATA, "game"), ignoredFile = join(gdir, "ignored-items.json"), aliasFile = join(gdir, "name-aliases.json"), stampFile = join(gdir, "source-fingerprint.json"), changesFile = join(gdir, "changes.json");
  let queue = Promise.resolve();   // one write at a time, so two decisions in a row never share a temp file
  const save = (file, data) => (queue = queue.catch(() => {}).then(() => writeVersioned(file, data, 1)));
  const mem = {};   // decisions are kept in memory after the first read, so the file is written from the whole truth
  const stored = (w) => (mem[w] ??= readVersioned(w === "i" ? ignoredFile : aliasFile, { schema: 1, fallback: {} }));
  const job = { running: false, started_at: null, finished_at: null, exit: null };
  let cache = { at: 0, fp: null };
  const nowFp = () => { if (Date.now() - cache.at > 60000) cache = { at: Date.now(), fp: fingerprint(gameDir) }; return cache.fp; };

  /** @param {Set<string> | null} gameNames */
  const status = (gameNames) => {
    const meta = readJson(join(gdir, "summary.json"), {}), stamp = readJson(stampFile, null), fp = nowFp();
    const extractedAt = meta.generated ?? null;
    let update = { available: false, reason: null };
    if (!fp) update = { available: false, reason: "game folder not found (set MSC_GAME_DIR)", unknown: true };
    else if (stamp?.hash) update = stamp.hash !== fp.hash ? { available: true, reason: "the game files changed since the last extract" } : { available: false, reason: "up to date" };
    else if (extractedAt && fp.newest > extractedAt) update = { available: true, reason: "game files are newer than the last extract" };
    const list = refusedList(gameNames);
    const known = stored("i"), cls = classifyRefused(list, { updateAvailable: update.available, extractedAt }, known);
    const fresh = [...cls.ignored].filter(([k]) => !known[k]);
    if (fresh.length) { for (const [k, v] of fresh) known[k] = v; forgetRefused(fresh.map(([k]) => k)); save(ignoredFile, known).catch((e) => log(`[game] could not save ignored-items: ${e.message}`)); }
    const byAll = {}; for (const v of Object.values(known)) byAll[v.class] = (byAll[v.class] || 0) + 1;
    const aliases = stored("a");
    return { game: { client_version: meta.version ?? null, extracted_at: extractedAt, folder_found: !!fp, folder_newest: fp?.newest ?? null }, update, extract: { ...job }, changes: readJson(changesFile, null), refused: { count: cls.pending.length, items: cls.pending.slice(0, 30), ignored: { count: Object.keys(known).length, by_class: byAll }, aliases: Object.keys(aliases).length } };
  };

  /** Starts the extract (tools/wz/extract-all.mjs) in its own process; when it ends well the new data is imported and the changes are written. */
  const startExtract = () => {
    if (job.running) return { ok: false, error: "an extract is already running" };
    if (!fingerprint(gameDir)) return { ok: false, error: "game folder not found (set MSC_GAME_DIR)" };
    mkdirSync(gdir, { recursive: true });
    const itemsFile = join(gdir, "items.json"), prevFile = join(gdir, "items.before.json"), before = readJson(join(gdir, "summary.json"), {});
    if (existsSync(itemsFile)) copyFileSync(itemsFile, prevFile);
    Object.assign(job, { running: true, started_at: new Date().toISOString(), finished_at: null, exit: null });
    const child = spawn(process.execPath, [join(hubDir, "tools", "wz", "extract-all.mjs"), gameDir], { cwd: hubDir, stdio: "ignore", windowsHide: true });
    child.on("error", (e) => { Object.assign(job, { running: false, finished_at: new Date().toISOString(), exit: -1 }); log(`[game] extract could not start: ${e.message}`); });
    child.on("exit", (code) => {
      Object.assign(job, { running: false, finished_at: new Date().toISOString(), exit: code });
      if (code !== 0) { log(`[game] extract ended with ${code} (see data/logs/wz-extract.log)`); return; }
      try {
        const next = readJson(itemsFile, []), d = diffGame(readJson(prevFile, []), Array.isArray(next) ? next : Object.values(next));
        const fp = fingerprint(gameDir); if (fp) writeFileSync(stampFile, JSON.stringify({ ...fp, at: new Date().toISOString() }));
        writeFileSync(changesFile, JSON.stringify({ at: new Date().toISOString(), from_version: before.version ?? null, ...d }));
        cache = { at: 0, fp: null }; log(`[game] extract done: ${d.counts.added} new, ${d.counts.changed} edited, ${d.counts.removed} removed`);
      } catch (e) { log(`[game] extract done, report failed: ${e.message}`); }
      try { afterExtract(); } catch (e) { log(`[game] import after extract failed: ${e.message}`); }
    });
    return { ok: true, started_at: job.started_at };
  };
  /**
   * The owner's decision about one unmatched name. kind: ignore | not_item | alias | undo. Stored additively (ignored-items.json, name-aliases.json); undo removes only the decision.
   * An alias needs the game item's id and name (the caller looked it up in game_items); the name key is then known to the resolver, so the next scan keeps the item.
   * @param {{ kind: string, name: string, item_id?: number, reason?: string }} b
   * @param {(id: number) => string | null} gameName
   */
  const triage = (b, gameName) => {
    const name = String(b.name ?? "").trim().slice(0, 120), k = keyOf(name);
    if (!k) return { ok: false, error: "name is empty" };
    const ign = stored("i"), ali = stored("a"), at = new Date().toISOString();
    if (b.kind === "ignore" || b.kind === "not_item") {
      const cls = b.kind === "ignore" ? "not-in-game" : "not-item";
      ign[k] = { name, class: cls, reason: String(b.reason || (b.kind === "ignore" ? "not in game" : "not an item")).slice(0, 200), by: "owner", at }; delete ali[k]; forgetRefused([k]);
    } else if (b.kind === "alias") {
      const gn = Number.isInteger(b.item_id) ? gameName(b.item_id) : null;
      if (!gn) return { ok: false, error: "item_id is not a game item" };
      ali[k] = { name, item_id: b.item_id, game_name: gn, at }; delete ign[k]; forgetRefused([k]);
    } else if (b.kind === "undo") {
      if (!ign[k] && !ali[k]) return { ok: false, error: "no decision stored for that name" };
      delete ign[k]; delete ali[k];
    } else return { ok: false, error: "unknown kind" };
    save(ignoredFile, ign).catch((e) => log(`[game] ignored-items save failed: ${e.message}`));
    save(aliasFile, ali).catch((e) => log(`[game] name-aliases save failed: ${e.message}`));
    setAliasKeys(Object.keys(ali).map((x) => x));
    log(`[game] triage ${b.kind}: ${name}${b.kind === "alias" ? " -> #" + b.item_id : ""}`);
    return { ok: true, kind: b.kind, name };
  };
  /** Decisions for the banner's lists (capped). */
  const decisions = () => { const ign = stored("i"), ali = stored("a"); setAliasKeys(Object.keys(ali)); return { ignored: Object.values(ign).slice(-300), aliases: Object.values(ali).slice(-300) }; };
  decisions();
  return { status, startExtract, job, triage, decisions };
}
