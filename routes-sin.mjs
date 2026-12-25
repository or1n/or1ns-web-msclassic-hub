// Sin Builder maths on the hub (ROADMAP B9). One request carries the build and returns the finished, declared-field result, so the page
// no longer imports the Sin Builder's formulas. The knowledge base is cached here by hash: the page sends the hash and uploads the base only
// when the hub has none (answer 409 { need: "kb" }). Planner searches run in a worker thread (seconds of work must not stall the extension's ingest).
import { Worker } from "node:worker_threads";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { LIMITS, runSinPlan } from "./lib/sin-plan.mjs";
import { runSinState, skillTable, STATE_LIMITS } from "./lib/sin-state.mjs";
import { kbGet, kbPut } from "./lib/sin-kb-cache.mjs";
import { runSinCalc, CALC_LIMITS } from "./lib/sin-calc.mjs";

const WORKER = new URL("./lib/sin-plan-worker.mjs", import.meta.url);
const MAX_RUNNING = 2, TIMEOUT_MS = 40_000;
let running = 0;

/** @param {any} input @returns {Promise<any>} */
export function planInWorker(input, { timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { workerData: input });
    const timer = setTimeout(() => { w.terminate(); reject(Object.assign(new Error("the search took too long"), { status: 504 })); }, timeoutMs);
    w.once("message", (m) => { clearTimeout(timer); w.terminate(); m.ok ? resolve(m.result) : reject(Object.assign(new Error(m.error), { status: 400 })); });
    w.once("error", (e) => { clearTimeout(timer); reject(e); });
  });
}

// State requests with heavy parts (200 ms per monster, up to 3000 swap deltas) go to one long-lived worker; plain ones stay inline.
const STATE_WORKER = new URL("./lib/sin-state-worker.mjs", import.meta.url);
const MAX_WAITING = 16;
/** @type {Worker | null} */ let stateWorker = null;
let seq = 0;
const waiting = new Map();   // id -> { resolve, reject, timer }

function dropStateWorker(err) {
  const w = stateWorker; stateWorker = null;
  w?.terminate();
  for (const p of waiting.values()) { clearTimeout(p.timer); p.reject(err); }
  waiting.clear();
}
function startStateWorker() {
  const w = new Worker(STATE_WORKER);
  w.on("message", (m) => {
    const p = waiting.get(m.id); if (!p) return;
    waiting.delete(m.id); clearTimeout(p.timer);
    if (!waiting.size) w.unref();
    m.ok ? p.resolve(m.result) : p.reject(Object.assign(new Error(m.error), { status: 400 }));
  });
  w.on("error", (e) => { if (stateWorker === w) dropStateWorker(e); });
  w.on("exit", () => { if (stateWorker === w) dropStateWorker(new Error("the calculation stopped")); });
  return w;
}
/** @param {any} input @returns {Promise<any>} */
export function stateInWorker(input, { timeoutMs = TIMEOUT_MS } = {}) {
  if (waiting.size >= MAX_WAITING) return Promise.reject(Object.assign(new Error("too many calculations are waiting; try again in a moment"), { status: 429 }));
  return new Promise((resolve, reject) => {
    const w = (stateWorker ??= startStateWorker()), id = ++seq;
    const timer = setTimeout(() => dropStateWorker(Object.assign(new Error("the calculation took too long"), { status: 504 })), timeoutMs);
    waiting.set(id, { resolve, reject, timer });
    w.ref();
    w.postMessage({ id, input });
  });
}
const isHeavy = (want) => !!(want.mobs?.length || want.deltas?.length || want.waysPick || want.ways);

const obj = (what) => (v) => (v && typeof v === "object" && !Array.isArray(v) ? { ok: true, value: v } : { ok: false, error: `${what}: must be an object` });
const list = (what, max) => (v) => (Array.isArray(v) && v.length <= max ? { ok: true, value: v } : { ok: false, error: `${what}: a list of at most ${max}` });
const kbRule = (v) => {
  const o = obj("kb")(v); if (!o.ok) return o;
  for (const [k, max] of [["items", 20000], ["scrolls", 5000], ["stars", 500]]) { const r = list("kb." + k, max)(v[k]); if (!r.ok) return r; }
  if (!v.slot_labels || !v.scroll_stats || !v.character) return { ok: false, error: "kb: slot_labels, scroll_stats and character required" };
  return { ok: true, value: v };
};
/** The parts every Sin request shares: the knowledge base (or its hash), the state, the character, who wears it. */
/** @param {any} v @returns {any} */
const COMMON = (v) => {
  if (!v || typeof v !== "object") return { ok: false, error: "body must be an object" };
  const hash = v.kbHash == null ? { ok: true, value: null } : s.string({ min: 64, max: 64, pattern: /^[0-9a-f]{64}$/ })(v.kbHash, "kbHash");
  /** @type {any} */ const h = hash; if (!h.ok) return h;
  /** @type {any} */ const kb = v.kb == null && h.value ? { ok: true, value: null } : kbRule(v.kb); if (!kb.ok) return kb;
  const st = obj("state")(v.state); if (!st.ok) return st;
  const ch = obj("char")(v.char); if (!ch.ok) return ch;
  if (!Number.isFinite(ch.value.level) || !Number.isFinite(ch.value.baseInt)) return { ok: false, error: "char: level and baseInt must be numbers" };
  const gender = s.string({ oneOf: ["male", "female", "any"] })(v.gender ?? "male", "gender"); if (!gender.ok) return gender;
  const pj = s.string({ max: 40 })(v.pieceJob ?? "usable", "pieceJob"); if (!pj.ok) return pj;
  /** @type {any} */ const share = v.resaleShare == null ? { ok: true, value: undefined } : s.number({ min: 0, max: 1 })(v.resaleShare, "resaleShare");
  if (!share.ok) return share;
  const sk = v.skillLevels == null ? { ok: true, value: undefined } : obj("skillLevels")(v.skillLevels); if (!sk.ok) return sk;
  return { ok: true, value: { kbHash: h.value, kb: kb.value, state: st.value, char: ch.value, gender: gender.value, pieceJob: pj.value, resaleShare: share.value, skillLevels: sk.value } };
};
/** @param {any} v @returns {any} */
const PLAN_BODY = (v) => {
  const c = COMMON(v); if (!c.ok) return c;
  const money = s.array(s.number({ min: 0, max: 1e12 }), { max: LIMITS.budgets });
  /** @type {any} */ const b = money(v.budgets ?? [], "budgets"), e = s.array(s.number({ min: 0, max: 1e12 }), { max: LIMITS.extra })(v.extra ?? [], "extra");
  if (!b.ok) return b; if (!e.ok) return e;
  /** @type {any} */ const ob = v.optimizeBudget == null ? { ok: true, value: 0 } : s.number({ min: 0, max: 1e12 })(v.optimizeBudget, "optimizeBudget");
  if (!ob.ok) return ob;
  return { ok: true, value: { ...c.value, budgets: b.value, extra: e.value, ways: v.ways === true, optimizeBudget: ob.value } };
};
const mobRule = s.object({ id: s.number({ min: 0, max: 1e9 }), level: s.number({ min: 0, max: 1000 }), defense: s.number({ min: 0, max: 1e6 }), avoid: s.number({ min: 0, max: 1e6 }), hp: s.number({ min: 0, max: 1e12 }) });
/** @param {any} v @returns {any} */
const STATE_BODY = (v) => {
  const c = COMMON(v); if (!c.ok) return c;
  const w = v.want == null ? {} : v.want;
  if (typeof w !== "object" || Array.isArray(w)) return { ok: false, error: "want: must be an object" };
  const buffs = v.buffs == null ? {} : obj("buffs")(v.buffs); if (buffs.ok === false) return buffs;
  const mobs = w.mobs == null ? { ok: true, value: undefined } : s.array(mobRule, { max: STATE_LIMITS.mobs })(w.mobs, "want.mobs"); if (!mobs.ok) return mobs;
  const deltas = w.deltas == null ? { ok: true, value: undefined } : list("want.deltas", STATE_LIMITS.deltas)(w.deltas); if (!deltas.ok) return deltas;
  let ways;
  if (w.ways != null) {
    const o = obj("want.ways")(w.ways); if (!o.ok) return o;
    if (Object.keys(o.value.books || {}).length > STATE_LIMITS.waysBooks) return { ok: false, error: `want.ways.books: at most ${STATE_LIMITS.waysBooks}` };
    ways = { budgetLeft: Number(o.value.budgetLeft) || 0, books: o.value.books || {} };
  }
  return { ok: true, value: { ...c.value, buffs: buffs.value ?? buffs, want: { mobs: mobs.value, deltas: deltas.value, points: w.points === true, waysPick: w.waysPick === true, ways } } };
};
const CALC_BODY = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "body must be an object" };
  if (v.checks != null && !(Array.isArray(v.checks) && v.checks.length <= CALC_LIMITS.checks)) return { ok: false, error: `checks: a list of at most ${CALC_LIMITS.checks}` };
  if (v.market != null && !(typeof v.market === "string" && v.market.length <= CALC_LIMITS.marketChars)) return { ok: false, error: "market: text up to 4 MB" };
  for (const k of ["scrolls", "buy", "damage", "stars"]) if (v[k] != null && (typeof v[k] !== "object" || Array.isArray(v[k]))) return { ok: false, error: `${k}: must be an object` };
  return { ok: true, value: { scrolls: v.scrolls, buy: v.buy, damage: v.damage, checks: v.checks, stars: v.stars, market: v.market, freshnessOf: typeof v.freshnessOf === "string" ? v.freshnessOf : undefined } };
};

/** The base the request names: its upload (kept under its hash) or the cached copy. null = the hub has none and the page must upload it. */
function resolveKb(input) {
  if (input.kb) {
    if (input.kbHash && !kbPut(input.kbHash, input.kb)) return { error: "kbHash is not the hash of kb" };
    return { kb: input.kb };
  }
  const kb = input.kbHash ? kbGet(input.kbHash) : null;
  return kb ? { kb } : { miss: true };
}
const fail = (c, req, res, e) => c.send(req, res, /** @type {any} */ (e)?.status || 500, { error: String(/** @type {any} */ (e)?.message || e).slice(0, 200) });

export const sinRoutes = createRouteTable()
  .add({
    method: "POST", path: "/api/sin/plan", limit: 8 * 1024 * 1024, body: PLAN_BODY,
    summary: "Sin Builder planner in one request: { kbHash, kb?, state, char, gender, pieceJob, resaleShare, skillLevels, budgets[], extra[], ways, optimizeBudget } -> { base, plans[], points[], ways[], optimize } (steps, end state and totals only; at most 24 plans, 12 points, 2000 ways). 409 { need: 'kb' } when the hub has no base under that hash.",
    handler: async (req, res, c) => {
      const input = PLAN_BODY(c.body).value, k = resolveKb(input);
      if (k.error) return c.send(req, res, 400, { error: k.error });
      if (k.miss) return c.send(req, res, 409, { need: "kb" });
      if (running >= MAX_RUNNING) return c.send(req, res, 429, { error: "a planner search is already running; try again in a moment" });
      running++;
      const t0 = Date.now();
      try {
        const out = await planInWorker({ ...input, kb: k.kb });
        return c.send(req, res, 200, { ...out, took_ms: Date.now() - t0 });
      } catch (e) { return fail(c, req, res, e); } finally { running--; }
    },
  })
  .add({
    method: "POST", path: "/api/sin/state", limit: 8 * 1024 * 1024, body: STATE_BODY,
    summary: "Sin Builder numbers for one build: { kbHash, kb?, state, char, gender, pieceJob, resaleShare, skillLevels, buffs, want } -> { build, skillFx, stats, tiles, slots, mobs?, deltas?, points?, waysPick?, ways? } (declared fields; want asks for mobs, deltas, points, waysPick, ways). 409 { need: 'kb' } when the hub has no base under that hash.",
    handler: async (req, res, c) => {
      const input = STATE_BODY(c.body).value, k = resolveKb(input);
      if (k.error) return c.send(req, res, 400, { error: k.error });
      if (k.miss) return c.send(req, res, 409, { need: "kb" });
      const t0 = Date.now();
      try {
        const job = { ...input, kb: k.kb };
        const out = isHeavy(input.want) ? await stateInWorker(job) : runSinState(job);
        return c.send(req, res, 200, { ...out, took_ms: Date.now() - t0 });
      } catch (e) { return fail(c, req, res, Object.assign(/** @type {any} */ (e), { status: /** @type {any} */ (e)?.status || 400 })); }
    },
  })
  .add({
    method: "GET", path: "/api/sin/skills",
    summary: "The Thief and Assassin skills the builder lists: { skills: { id: { name, job, max, slug, text[level] } } } (text = what that level does, worked out on the hub).",
    handler: (req, res, c) => c.send(req, res, 200, { skills: skillTable() }),
  })
  .add({
    method: "POST", path: "/api/sin/calc", limit: 5 * 1024 * 1024, body: CALC_BODY,
    summary: "Thief Planner and workbook calculators: { scrolls, buy, damage, checks[], stars, market (export text), freshnessOf } -> { paths[], buy, damage, checks[], stars, market[], freshness } (each part only when asked).",
    handler: (req, res, c) => { try { return c.send(req, res, 200, runSinCalc(CALC_BODY(c.body).value)); } catch (e) { return fail(c, req, res, Object.assign(e, { status: 400 })); } },
  });

export { runSinPlan };
