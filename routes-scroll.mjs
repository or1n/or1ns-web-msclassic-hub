// Scroll Lab maths on the hub (ROADMAP B9, D5). The page sends filters, settings and its scroll list; the hub loads the listings, runs the engine
// in a worker thread and returns ranked rows with declared fields. One request per change; a newer request aborts the older one in the page.
import { Worker } from "node:worker_threads";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { LIMITS } from "./lib/scroll-calc.mjs";
import { loadListings, baseStats, sellFactorFor, scannedEquips, SLOT_OF } from "./lib/scroll-data.mjs";
import { MARKET_TAX } from "../../../shared/js/market-tax.mjs";
import { calEntry } from "./routes-market-lib.mjs";

const WORKER = new URL("./lib/scroll-calc-worker.mjs", import.meta.url);
const MAX_RUNNING = 3, TIMEOUT_MS = 40_000;
let running = 0;

/** @param {string} op @param {any} input @returns {Promise<any>} */
export function scrollInWorker(op, input, { timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { workerData: { op, input } });
    const timer = setTimeout(() => { w.terminate(); reject(Object.assign(new Error("the calculation took too long"), { status: 504 })); }, timeoutMs);
    w.once("message", (m) => { clearTimeout(timer); w.terminate(); m.ok ? resolve(m.result) : reject(Object.assign(new Error(m.error), { status: 400 })); });
    w.once("error", (e) => { clearTimeout(timer); reject(e); });
  });
}

const num = (min, max) => s.number({ min, max });
const SETTING_RULES = { maxSlots: num(0, 12), sellQ: num(0, 100), fee: num(0, 50), low: num(0, 100), high: num(100, 2000), destroy: num(0, 100), riskTol: num(0, 50), capital: num(0, 1e13), ageMinutes: num(1, 60), base: num(-1e6, 1e6), target: num(-1e6, 1e6) };
const STATS = ["watk", "matk", "str", "dex", "int", "luk", "acc", "avoid", "wdef", "mdef", "speed", "jump", "critRate", "critDmg", "critDamage", "hp", "mp"];

/** @param {any} v */
function settings(v) {
  if (!v || typeof v !== "object") return { ok: false, error: "settings must be an object" };
  const out = { stat: "", sellBasis: "realistic" };
  const st = s.string({ max: 20 })(v.stat, "stat"); if (!st.ok) return st;
  if (!STATS.includes(/** @type {any} */ (st).value)) return { ok: false, error: "stat: unknown" };
  out.stat = /** @type {any} */ (st).value;
  out.sellBasis = v.sellBasis === "asks" ? "asks" : "realistic";
  for (const [k, rule] of Object.entries(SETTING_RULES)) {
    if (v[k] == null) { if (k === "target") { out[k] = null; continue; } if (k === "base" || k === "capital" || k === "riskTol" || k === "destroy" || k === "ageMinutes") { out[k] = k === "ageMinutes" ? 60 : 0; continue; } return { ok: false, error: `settings.${k}: required` }; }
    const r = /** @type {any} */ (rule)(v[k], k); if (!r.ok) return r; out[k] = r.value;
  }
  return { ok: true, value: out };
}
/** @param {any} v */
function scrollList(v) {
  if (!Array.isArray(v) || v.length > LIMITS.scrolls) return { ok: false, error: `scrolls: a list of at most ${LIMITS.scrolls}` };
  const out = [];
  for (const x of v) {
    if (!x || typeof x !== "object") return { ok: false, error: "scrolls: objects only" };
    for (const k of ["success", "gain", "price"]) if (!Number.isFinite(x[k])) return { ok: false, error: `scrolls.${k}: a number` };
    out.push({ id: x.id ?? null, label: String(x.label ?? "").slice(0, 80), tier: String(x.tier ?? "").slice(0, 20), success: x.success, gain: x.gain, price: x.price, destroyOnFail: Number.isFinite(x.destroyOnFail) ? x.destroyOnFail : undefined, stat: x.stat, book: Array.isArray(x.book) ? x.book.slice(0, 400) : undefined });
  }
  return { ok: true, value: out };
}
const state = (v) => { const g = num(0, 12)(v.s, "s"), h = num(-1e6, 1e6)(v.g, "g"); return !g.ok ? g : !h.ok ? h : { ok: true, value: { s: /** @type {any} */ (g).value, g: /** @type {any} */ (h).value } }; };

/** @param {boolean} needState @param {boolean} needPrice */
const ITEM_BODY = (needState, needPrice) => (v) => {
  if (!v || typeof v !== "object") return { ok: false, error: "body must be an object" };
  const id = s.int({ min: 1, max: 1e9 })(v.itemId, "itemId"); if (!id.ok) return id;
  const st = settings(v.settings); if (!st.ok) return st;
  const sc = scrollList(v.scrolls ?? []); if (!sc.ok) return sc;
  const out = { itemId: /** @type {any} */ (id).value, settings: /** @type {any} */ (st).value, scrolls: /** @type {any} */ (sc).value, s: 0, g: 0, price: 0 };
  if (needState) { const q = state(v); if (!q.ok) return q; Object.assign(out, /** @type {any} */ (q).value); }
  if (needPrice) { const p = num(0, 1e13)(v.price ?? 0, "price"); if (!p.ok) return p; out.price = /** @type {any} */ (p).value; }
  return { ok: true, value: out };
};

const toSt = (o, db, item) => {
  const cal = calEntry(db).value;
  return { stat: o.stat, maxSlots: o.maxSlots, sellQ: o.sellQ, fee: MARKET_TAX * 100, low: o.low, high: o.high, destroy: o.destroy, riskTol: o.riskTol, capital: o.capital, ageMinutes: o.ageMinutes, base: o.base, target: o.target ?? null,
    npc: 0, sellFactor: sellFactorFor(cal, item?.id, item?.site_sub || item?.category, o.sellBasis) };
};

/** Run a job with the concurrency cap; every failure becomes a JSON answer. */
async function guarded(req, res, c, job) {
  if (running >= MAX_RUNNING) return c.send(req, res, 429, { error: "Scroll Lab is busy with other calculations; try again in a moment" });
  running++;
  const t0 = Date.now();
  try { const out = await job(); return c.send(req, res, 200, { ...out, took_ms: Date.now() - t0 }); }
  catch (e) { return c.send(req, res, /** @type {any} */ (e)?.status || 500, { error: String(/** @type {any} */ (e)?.message || e).slice(0, 200) }); }
  finally { running--; }
}
/** Listings and base stats of one item, and the settings that go with them. */
function itemInput(c, b) {
  const { item, listings, removed } = loadListings(c.db, b.itemId);
  if (!item) throw Object.assign(new Error("unknown item"), { status: 404 });
  const base = baseStats(c.db, item.name);
  const st = toSt({ ...b.settings, maxSlots: b.settings.maxSlots }, c.db, item);
  st.npc = Number(base.npc_price) || 0;
  const own = calEntry(c.db).value?.items?.[item.id];
  st.cal = own ? { perDay: own.perDay ?? null, clearDays: own.clearDays ?? null } : null;
  if (!(b.settings.base > 0) && Number.isFinite(base[st.stat])) st.base = Number(base[st.stat]) || 0;
  return { item, removed, listings, st, base };
}

const COMPARE_BODY = (v) => { const b = ITEM_BODY(false, false)({ ...v, itemId: 1 }); if (!b.ok) return b; const ids = s.array(s.int({ min: 1, max: 1e9 }), { max: LIMITS.peers })(v.peerIds, "peerIds"); if (!ids.ok) return ids; const t = num(-1e6, 1e6)(v.target, "target"); if (!t.ok) return t; const ts = s.array(num(-1e6, 1e6), { max: LIMITS.tables })(v.targets ?? [], "targets"); if (!ts.ok) return ts; return { ok: true, value: { ...b.value, targets: /** @type {any} */ (ts).value, peerIds: /** @type {any} */ (ids).value, target: /** @type {any} */ (t).value } }; };
const HOT_BODY = (v) => {
      if (!v || typeof v !== "object") return { ok: false, error: "body must be an object" };
      const o = v.options ?? {};
      const opt = {};
      for (const [k, rule] of Object.entries({ fee: num(0, 50), sellQ: num(0, 100), low: num(0, 100), high: num(100, 2000), capital: num(0, 1e13), minP: num(1, 100), minRoi: num(1, 1000), reactionMin: num(0, 240), riskTol: num(0, 50) })) { const r = /** @type {any} */ (rule)(o[k] ?? (k === "capital" || k === "riskTol" ? 0 : k === "reactionMin" ? 30 : k === "minP" ? 70 : k === "minRoi" ? 25 : undefined), k); if (!r.ok) return r; opt[k] = r.value; }
      const mode = s.string({ oneOf: ["outliers", "steady", "all"] })(o.mode ?? "steady", "mode"); if (!mode.ok) return mode;
      const f = v.filter ?? {};
      const tier = s.string({ oneOf: ["all", "sure", "steady", "gamble"] })(f.tier ?? "all", "tier"); if (!tier.ok) return tier;
      const sort = s.string({ oneOf: ["profit", "roi", "wins", "trust", "cost"] })(f.sort ?? "profit", "sort"); if (!sort.ok) return sort;
      const gender = s.string({ oneOf: ["male", "female", "any"] })(f.gender ?? "male", "gender"); if (!gender.ok) return gender;
      const hiddenCats = s.array(s.string({ max: 60 }), { max: 100 })(f.hiddenCats ?? [], "hiddenCats"); if (!hiddenCats.ok) return hiddenCats;
      const hidden = s.array(s.int({ min: 0, max: 1e9 }), { max: 5000 })(f.hidden ?? [], "hidden"); if (!hidden.ok) return hidden;
      const chars = s.array((/** @type {any} */ x) => (x && typeof x === "object" ? { ok: true, value: { job: String(x.job ?? "").slice(0, 20), level: Number(x.level) || 0 } } : { ok: false, error: "chars: objects" }), { max: 20 })(f.chars ?? [], "chars"); if (!chars.ok) return chars;
      const bs = v.scrollsBySlot ?? {};
      if (!bs || typeof bs !== "object") return { ok: false, error: "scrollsBySlot must be an object" };
      const by = {};
      for (const [slot, stats] of Object.entries(bs)) { if (!Object.values(SLOT_OF).includes(slot) || !stats || typeof stats !== "object") return { ok: false, error: "scrollsBySlot: unknown slot" }; by[slot] = {}; for (const [stat, list] of Object.entries(stats)) { if (!STATS.includes(stat)) return { ok: false, error: "scrollsBySlot: unknown stat" }; const l = scrollList(list); if (!l.ok) return l; by[slot][stat] = l.value; } }
      return { ok: true, value: { options: { ...opt, mode: /** @type {any} */ (mode).value }, filter: { tier: /** @type {any} */ (tier).value, sort: /** @type {any} */ (sort).value, gender: /** @type {any} */ (gender).value, hidden: Object.fromEntries(/** @type {any} */ (hidden).value.map((i) => [i, true])), chars: /** @type {any} */ (chars).value.filter((x) => x), showAll: f.showAll === true, hiddenCats: /** @type {any} */ (hiddenCats).value }, scrollsBySlot: by, sellBasis: v.sellBasis === "asks" ? "asks" : "realistic" } };
};

const BASE_SUMMARY = "Needs { itemId, settings: { stat, maxSlots, sellQ, fee, low, high, destroy, riskTol, capital, ageMinutes, base, target, sellBasis }, scrolls[] }.";
export const scrollRoutes = createRouteTable()
  .add({ method: "POST", path: "/api/scroll/lab", limit: 2 * 1024 * 1024, body: ITEM_BODY(false, false),
    summary: `Scroll Lab item page in one request: market overview, cheapest route, every target, merching list (at most ${LIMITS.rows}) and market cells. ${BASE_SUMMARY}`,
    handler: (req, res, c) => guarded(req, res, c, async () => { const b = ITEM_BODY(false, false)(c.body).value; const x = itemInput(c, b);
      const out = await scrollInWorker("lab", { listings: x.listings, st: x.st, scrolls: b.scrolls });
      return { item: { id: x.item.id, name: x.item.name, level: x.item.level, usual: x.item.usual, site_sub: x.item.site_sub }, base: x.base, removedCount: x.removed, ...out }; }) })
  .add({ method: "POST", path: "/api/scroll/policy", limit: 2 * 1024 * 1024, body: ITEM_BODY(true, true),
    summary: `The step table of one listing's plan (slots left s, stat total g, price). ${BASE_SUMMARY}`,
    handler: (req, res, c) => guarded(req, res, c, async () => { const b = ITEM_BODY(true, true)(c.body).value; const x = itemInput(c, b);
      return scrollInWorker("policy", { listings: x.listings, st: x.st, scrolls: b.scrolls, s: b.s, g: b.g, price: b.price }); }) })
  .add({ method: "POST", path: "/api/scroll/options", limit: 2 * 1024 * 1024, body: ITEM_BODY(true, false),
    summary: `Every option at one state (sell it, or each scroll once): rows with value, odds and the best marked. ${BASE_SUMMARY}`,
    handler: (req, res, c) => guarded(req, res, c, async () => { const b = ITEM_BODY(true, false)(c.body).value; const x = itemInput(c, b);
      return scrollInWorker("options", { listings: x.listings, st: x.st, scrolls: b.scrolls, s: b.s, g: b.g }); }) })
  .add({ method: "POST", path: "/api/scroll/compare", limit: 2 * 1024 * 1024,
    body: COMPARE_BODY,
    summary: `Cheapest route to a target for every variant of a slot (peerIds, at most ${LIMITS.peers}): rows { id, name, route, start, finished, listings }. ${BASE_SUMMARY}`,
    handler: (req, res, c) => guarded(req, res, c, async () => { const b = COMPARE_BODY(c.body).value, sc = b.scrolls, sg = b.settings;
      const cal = calEntry(c.db).value;
      const peers = [];
      for (const id of b.peerIds) {
        const { item, listings } = loadListings(c.db, id); if (!item) continue;
        peers.push({ id, name: item.name, icon_url: item.icon_url, listings, base: baseStats(c.db, item.name), sellFactor: sellFactorFor(cal, id, item.site_sub, sg.sellBasis) });
      }
      return scrollInWorker("compare", { peers, st: toSt(sg, c.db, null), scrolls: sc, target: b.target, targets: b.targets }); }) })
  .add({ method: "POST", path: "/api/scroll/hot", limit: 4 * 1024 * 1024,
    body: HOT_BODY,
    summary: `Hot: the best ways over every scanned item (at most ${LIMITS.items} items): { options, filter, scrollsBySlot } -> { ways[], funnel, info, hiddenByChars, plan }.`,
    handler: (req, res, c) => guarded(req, res, c, async () => {
      const b = HOT_BODY(c.body).value, cal = calEntry(c.db).value;
      const sets = [];
      for (const it of scannedEquips(c.db, LIMITS.items)) {
        const slot = SLOT_OF[it.site_sub], scrollsByStat = b.scrollsBySlot[slot];
        if (!scrollsByStat) continue;
        const { listings } = loadListings(c.db, it.id);
        const base = baseStats(c.db, it.name);
        const own = cal?.items?.[it.id];
        const calib = cal ? { ...(own || { perDay: null, clearDays: null, prior: true }), homogeneous: own?.category === "Scrolls", stress: own?.factor ?? cal.priors?.Scrolls ?? cal.priors?._all ?? 0.76 } : null;
        sets.push({ item: { id: it.id, name: it.name, category: it.site_sub, icon_url: it.icon_url, job: it.job ?? null, level: it.level ?? null, game_id: it.game_id ?? null }, listings, maxSlots: base.slots || 7, base, scrollsByStat, cal: calib, sellFactor: sellFactorFor(cal, it.id, it.site_sub, b.sellBasis) });
      }
      const o = b.options;
      return scrollInWorker("hot", { sets, opt: { fee: MARKET_TAX, riskTol: o.riskTol / 100, sellQ: o.sellQ / 100, low: o.low / 100, high: o.high / 100, capital: o.capital || 0, mode: o.mode, minP: o.minP / 100, minRoi: o.minRoi / 100, reactionMin: o.reactionMin, survival: cal?.survival }, filter: b.filter });
    }) });
