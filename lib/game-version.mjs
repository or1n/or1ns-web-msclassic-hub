// Game version and maintenance: what our own game-file extract is, what Nexon's posts say is the newest update, and whether the two agree.
// Facts kept in data/game/version.json (versioned JSON, rebuilt at hub start and whenever /api/nexon/post saves a post):
//   extract: build id and manifest hash of the installed client (Nexon launcher patchdata), WZ version, extract date, game folder fingerprint
//   maintenance: every maintenance post by post id (scheduled or unscheduled, start/end in UTC, raw text kept)
//   patch_notes: the update patch-notes posts, by post id
// The extract holds no "v.3.1.0" string (the exe has no version resource), so its version is inferred from dates and marked as inferred.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { readVersioned, writeVersioned } from "../../../../shared/node/versioned-json.mjs";
import { parseMaintenance, parsePatchNotes, sameUpdate } from "./maintenance.mjs";
import { GAME_DIR } from "./game-watch.mjs";

const SCHEMA = 1;
const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const t = (s) => { const n = Date.parse(s); return Number.isFinite(n) ? n : null; };
let rev = 0;
/** Changes whenever the store is rebuilt (memo version key). */
export const gameVersionRev = () => rev;

/** The Nexon launcher keeps "<build>.manifest.hash" next to the patch folder; its name is the build id and its time is when the patch was installed. */
export function readClientBuild(patchDir) {
  try {
    let best = null;
    for (const f of readdirSync(patchDir)) {
      const m = /^(\d+)\.manifest\.hash$/.exec(f); if (!m) continue;
      const st = statSync(join(patchDir, f)); if (!best || st.mtimeMs > best.at) best = { f, build: m[1], at: st.mtimeMs };
    }
    if (!best) return null;
    return { build: best.build, manifest_hash: String(readFileSync(join(patchDir, best.f), "utf8")).trim().slice(0, 64), installed_at: new Date(best.at).toISOString() };
  } catch { return null; }
}

/** The extract's own facts from files it wrote (data/game/summary.json, source-fingerprint.json) and the installed client. */
export function readExtractFacts(DATA, patchDir = join(dirname(dirname(GAME_DIR)), "patchdata")) {
  const sum = readJson(join(DATA, "game", "summary.json")), fp = readJson(join(DATA, "game", "source-fingerprint.json")), cb = readClientBuild(patchDir);
  return {
    extracted_at: fp?.at || sum?.generated || null, wz_version: sum?.version ?? null,
    source_hash: fp?.hash ?? null, source_files: fp?.files ?? null, source_newest: fp?.newest ?? null,
    client_build: cb?.build ?? null, manifest_hash: cb?.manifest_hash ?? null, installed_at: cb?.installed_at ?? null,
  };
}

/** Parses every saved news post. Reads data/nexon/posts only (one folder, no recursion). */
export function readPosts(DATA) {
  const dir = join(DATA, "nexon", "posts"), maintenance = [], patch_notes = [];
  if (!existsSync(dir)) return { maintenance, patch_notes };
  for (const f of readdirSync(dir)) {
    if (!f.startsWith("news-")) continue;
    const p = readJson(join(dir, f)); if (!p) continue;
    const m = parseMaintenance(p); if (m) { maintenance.push(m); continue; }
    const n = parsePatchNotes(p); if (n) patch_notes.push(n);
  }
  maintenance.sort((a, b) => (t(b.start) ?? t(b.posted) ?? 0) - (t(a.start) ?? t(a.posted) ?? 0));
  patch_notes.sort((a, b) => String(b.posted).localeCompare(String(a.posted)));
  return { maintenance, patch_notes };
}

/** Builds the store and writes it (atomic). `history` keeps each different extract that was seen, newest last, up to 30. */
export function rebuildGameVersion(DATA, { patchDir = undefined, write = true } = /** @type {{ patchDir?: string, write?: boolean }} */ ({})) {
  const file = join(DATA, "game", "version.json"), prev = readVersioned(file, { schema: SCHEMA, fallback: {}, damaged: "fallback" });   // derived, rebuilt below
  const extract = readExtractFacts(DATA, patchDir), posts = readPosts(DATA);
  const history = Array.isArray(prev.history) ? prev.history.slice() : [];
  const last = history[history.length - 1];
  if (extract.extracted_at && (!last || last.extracted_at !== extract.extracted_at || last.client_build !== extract.client_build)) history.push({ extracted_at: extract.extracted_at, client_build: extract.client_build, wz_version: extract.wz_version });
  const store = { extract, history: history.slice(-30), maintenance: posts.maintenance, patch_notes: posts.patch_notes };
  rev++;
  if (write) writeVersioned(file, store, SCHEMA).catch(() => { /* the answer still works from memory */ });
  return store;
}

const endOf = (m) => t(m.actual_end) ?? t(m.end);
const brief = (m) => ({ post_id: m.post_id, title: m.title, kind: m.kind, scope: m.scope, emergency: m.emergency, start: m.start, end: m.end, actual_end: m.actual_end, actual_end_zone_doubt: m.actual_end_zone_doubt, version: m.version, completed: m.completed, compensation_hours: m.compensation_hours, reason: m.reason, start_text: m.start_text, end_text: m.end_text });

/** The route body from a store. `now` is a time stamp in ms. Caps: 10 recent maintenances, 30 timeline entries. */
export function describeGameVersion(store, now = Date.now()) {
  const ex = store.extract || {}, exAt = t(ex.extracted_at), instAt = t(ex.installed_at);
  const all = store.maintenance || [], games = all.filter((m) => m.scope === "game" && m.start);
  // updates that reached the game, oldest first for the version walk
  const deploys = games.filter((m) => t(m.start) <= now).sort((a, b) => t(a.start) - t(b.start));
  const newest = deploys[deploys.length - 1] || null;
  const doneDeploys = deploys.filter((m) => { const e = endOf(m); return e != null && e <= now && (m.completed || e <= now); });
  const verAt = (ms) => { let v = null; for (const m of doneDeploys) if (m.version && endOf(m) <= ms) v = m.version; return v; };
  const lastVersion = (() => { let v = null; for (const m of doneDeploys) if (m.version) v = m.version; return v; })();
  const running = (m) => m && t(m.start) <= now && !m.completed && (endOf(m) == null || endOf(m) > now);

  let upToDate = null, reason;
  if (!exAt) reason = "The extract has no saved date, so it cannot be compared with the news.";
  else if (instAt != null && exAt < instAt) { upToDate = false; reason = `The game was patched on ${ex.installed_at.slice(0, 16).replace("T", " ")} UTC, after the extract (${ex.extracted_at.slice(0, 16).replace("T", " ")} UTC).`; }
  else if (!newest) reason = "No update or maintenance post is saved yet, so there is nothing to compare with.";
  else if (running(newest)) reason = "A maintenance is running now; compare again when it ends.";
  else if (endOf(newest) == null) reason = `The end time of "${newest.title}" could not be read from the post.`;
  else if (exAt < endOf(newest)) { upToDate = false; reason = `The newest update post ("${newest.title}") ended after the extract was made.`; }
  else { upToDate = true; reason = `The extract was made after the newest update post ("${newest.title}") ended${instAt != null ? " and after the client was last patched" : ""}.`; }

  const upcoming = (store.patch_notes || []).find((n) => n.version && !deploys.some((m) => sameUpdate(m.version, n.version))) || null;
  const nextM = all.filter((m) => m.start && t(m.start) > now && !m.completed).sort((a, b) => t(a.start) - t(b.start))[0] || null;
  const curM = all.find((m) => m.start && running(m)) || null;
  const recent = all.filter((m) => m.start && t(m.start) <= now).slice(0, 10).map(brief);
  return {
    extract: { version: exAt ? verAt(exAt) : null, version_source: "inferred: newest version stated in a maintenance post that ended before the extract date", build: ex.client_build, manifest_hash: ex.manifest_hash, wz_version: ex.wz_version, extracted_at: ex.extracted_at, client_installed_at: ex.installed_at },
    latest_news: newest ? { version: newest.version, last_version: lastVersion, post_id: newest.post_id, date: newest.start, title: newest.title } : null,
    upcoming_patch_notes: upcoming ? { version: upcoming.version, post_id: upcoming.post_id, title: upcoming.title } : null,
    up_to_date: upToDate, reason,
    maintenance: { next: nextM ? { start: nextM.start, end: nextM.end, kind: nextM.kind, post_id: nextM.post_id } : null, current: !!curM, current_post_id: curM?.post_id ?? null, recent },
    timeline: deploys.slice().reverse().slice(0, 30).map((m) => ({ post_id: m.post_id, date: m.start, end: m.actual_end || m.end, version: m.version, title: m.title, kind: m.kind, patch_notes_post_id: (store.patch_notes || []).find((n) => sameUpdate(n.version, m.version))?.post_id ?? null })),
    generated_at: new Date(now).toISOString(),
  };
}
