import { cols } from "./fields.mjs";
import { safeFetch } from "../../../../shared/node/safe-fetch.mjs";
import { txBegin, txCommit, txRollback } from "./sql.mjs";
// ClassicRank fashion (https://classicrank.com/fashion): how many characters were seen wearing each Cash Shop item.
// A worn Cash Shop item can no longer be traded, so wearers = copies taken off the market for good, and a sign the item is liked.
// The page is public; ClassicRank's robots.txt welcomes crawlers and assistants. It is rebuilt hourly there, so it is read at most
// once an hour here, with a plain identifying User-Agent, one window after another (no parallel requests).

const BASE = "https://classicrank.com/fashion";
const UA = "MSClassic-Hub/1.0 (personal market notes; reads the public fashion page at most hourly)";
export const WINDOWS = { all: "", "30d": "30d", "14d": "14d", "7d": "7d", "1d": "1d" };

export function ensureWornTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS worn (
    game_id INTEGER NOT NULL, world TEXT NOT NULL, win TEXT NOT NULL, day TEXT NOT NULL,
    name TEXT, slot TEXT, rank INTEGER, wearers INTEGER, female_pct INTEGER, change INTEGER, captured_at TEXT NOT NULL,
    PRIMARY KEY (game_id, world, win, day))`);
}

const unesc = (s) => s.replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const num = (s) => { const n = Number(String(s || "").replace(/[^0-9-]/g, "")); return Number.isFinite(n) ? n : null; };

/** The "Hot or not: every Cash Shop item" list of one fashion page: [{ rank, game_id, name, slot, female_pct, change, wearers }]. */
export function parseFashion(html) {
  const out = new Map();
  // each row's fields are read on their own, so a wrapper or an extra element the site adds does not lose the row
  const field = (row, re) => re.exec(row)?.[1] ?? "";
  for (const part of html.split(/<li\b[^>]*>/).slice(1)) {
    const row = part.split("</li>")[0];
    const id = Number(field(row, /src="[^"]*\/items\/mcw\/(\d+)\.png/)), rank = field(row, /class="fpos"[^>]*>\s*(\d+)/), name = field(row, /<b>([^<]+)<\/b>/);
    const wearers = field(row, /class="fn"[^>]*>\s*([\d,]+)/);
    if (!id || !rank || !name || !wearers) continue;
    // an item shows in several blocks (top 15, by slot); the full list comes last, so the last one wins
    const pct = field(row, /(\d+)% of the people/), ch = field(row, /class="fchg[^"]*"[^>]*>([^<]*)</);
    out.set(id, { rank: Number(rank), game_id: id, name: unesc(name).trim(), slot: unesc(field(row, /<small class="muted">([^<]*)/)).trim() || null, female_pct: pct ? Number(pct) : null,
      change: /▲/.test(ch) ? num(ch) : /▼/.test(ch) ? -num(ch) : ch.includes("NEW") ? null : 0, wearers: num(wearers) });
  }
  return [...out.values()];
}

/** @param {string} [win] @param {string} [world] */
export async function fetchFashion(win = "all", world = "windia") {
  const q = new URLSearchParams({ world }); if (WINDOWS[win]) q.set("w", WINDOWS[win]);
  let r = await safeFetch(`${BASE}?${q}`, { allow: ["classicrank.com"], maxBytes: 3_000_000, maxPerMinute: 4, headers: { "User-Agent": UA, Accept: "text/html" } });
  // a first request is sometimes turned away (403/429/503); one calm retry, never more
  if (!r.ok && [403, 429, 503].includes(r.status)) { await new Promise((ok) => setTimeout(ok, 20000)); r = await safeFetch(`${BASE}?${q}`, { allow: ["classicrank.com"], maxBytes: 3_000_000, maxPerMinute: 4, headers: { "User-Agent": UA, Accept: "text/html" } }); }
  if (!r.ok) throw new Error(`classicrank ${win}: HTTP ${r.status}`);
  return parseFashion(r.text());
}

export function saveWorn(db, rows, { win, world, at = new Date().toISOString() }) {
  ensureWornTable(db);
  const st = db.prepare(`INSERT OR REPLACE INTO worn (game_id, world, win, day, name, slot, rank, wearers, female_pct, change, captured_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const day = at.slice(0, 10);
  txBegin(db); try { for (const r of rows) st.run(r.game_id, world, win, day, r.name, r.slot, r.rank, r.wearers, r.female_pct, r.change, at); txCommit(db); } catch (e) { txRollback(db); throw e; }
  return rows.length;
}

/** A fashion page the browser extension sent: the world and window come from its address (no w = lifetime, no world = all worlds). */
export function saveFashionPage(db, { url, html }) {
  const u = new URL(url), win = u.searchParams.get("w") || "all", world = u.searchParams.get("world") || "all";
  if (!(win in WINDOWS)) return { saved: 0, error: `unknown window ${win}` };
  const rows = parseFashion(html);
  return { saved: rows.length ? saveWorn(db, rows, { win, world }) : 0, win, world };
}

let last = 0;
/** Reads every window (all time, 30, 7, 1 day) once, if the last read is an hour old. Returns { windows: {win: count} } or { skipped }. */
/** @param {any} db @param {{ world?: string, force?: boolean, log?: (m: string) => void }} [opts] */
export async function refreshWorn(db, { world = "windia", force = false, log = () => {} } = {}) {
  if (!force && Date.now() - last < 3600e3) return { skipped: true, next_in_s: Math.round((3600e3 - (Date.now() - last)) / 1000) };
  last = Date.now();
  const res = {};
  for (const win of Object.keys(WINDOWS).filter((w) => w !== "all")) {   // lifetime is refused to non-browsers: the extension sends it
    try { const rows = await fetchFashion(win, world); res[win] = saveWorn(db, rows, { win, world }); }
    catch (e) { res[win] = String(e.message || e); log(`classicrank ${win}: ${e.message || e}`); }
  }
  return { windows: res, at: new Date().toISOString() };
}

/** Latest wearers per game id: Map(game_id -> { all, d30, d7, d1, rank, slot, female_pct, name, change, history: [{day, all}] }) */
export function wornByGameId(db, world = "windia") {
  const out = new Map();
  const pick = (wd) => db.prepare(`SELECT ${cols("worn", "w")} FROM worn w JOIN (SELECT win, MAX(day) d FROM worn WHERE world = ? GROUP BY win) m ON m.win = w.win AND m.d = w.day WHERE w.world = ?`).all(wd, wd);
  const mine = pick(world), have = new Set(mine.map((r) => r.win));
  // a window this world has no read of yet comes from the all-worlds page (marked, as it counts both worlds)
  const latest = [...mine, ...pick("all").filter((r) => !have.has(r.win)).map((r) => ({ ...r, all_worlds: true }))];
  for (const r of latest) {
    const o = out.get(r.game_id) || { game_id: r.game_id, name: r.name, slot: r.slot, female_pct: r.female_pct, history: [] };
    const k = { all: "all", "30d": "d30", "14d": "d14", "7d": "d7", "1d": "d1" }[r.win];
    o[k] = r.wearers; if (r.all_worlds) o[k + "_all_worlds"] = true; if (r.win === "all") { o.rank = r.rank; o.change = r.change; }
    out.set(r.game_id, o);
  }
  for (const r of db.prepare(`SELECT game_id, day, wearers FROM worn WHERE world IN (?, 'all') AND win = 'all' ORDER BY day`).all(world)) out.get(r.game_id)?.history.push({ day: r.day, worn: r.wearers });
  return out;
}
