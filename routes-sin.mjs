// Sin Builder maths on the hub (ROADMAP B9). One request carries the whole build and returns the finished, declared-field result, so the page
// no longer imports the planner's search code. The search runs in a worker thread (seconds of work must not stall the extension's ingest).
import { Worker } from "node:worker_threads";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { LIMITS, runSinPlan } from "./lib/sin-plan.mjs";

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

const obj = (what) => (v) => (v && typeof v === "object" && !Array.isArray(v) ? { ok: true, value: v } : { ok: false, error: `${what}: must be an object` });
const list = (what, max) => (v) => (Array.isArray(v) && v.length <= max ? { ok: true, value: v } : { ok: false, error: `${what}: a list of at most ${max}` });
const kbRule = (v) => {
  const o = obj("kb")(v); if (!o.ok) return o;
  for (const [k, max] of [["items", 20000], ["scrolls", 5000], ["stars", 500]]) { const r = list("kb." + k, max)(v[k]); if (!r.ok) return r; }
  if (!v.slot_labels || !v.scroll_stats || !v.character) return { ok: false, error: "kb: slot_labels, scroll_stats and character required" };
  return { ok: true, value: v };
};
/** @param {any} v @returns {any} */
const BODY = (v) => {
  if (!v || typeof v !== "object") return { ok: false, error: "body must be an object" };
  /** @type {any} */ const kb = kbRule(v.kb); if (!kb.ok) return kb;
  const st = obj("state")(v.state); if (!st.ok) return st;
  const ch = obj("char")(v.char); if (!ch.ok) return ch;
  if (!Number.isFinite(ch.value.level) || !Number.isFinite(ch.value.baseInt)) return { ok: false, error: "char: level and baseInt must be numbers" };
  const money = s.array(s.number({ min: 0, max: 1e12 }), { max: LIMITS.budgets });
  /** @type {any} */ const b = money(v.budgets ?? [], "budgets"), e = s.array(s.number({ min: 0, max: 1e12 }), { max: LIMITS.extra })(v.extra ?? [], "extra");
  if (!b.ok) return b; if (!e.ok) return e;
  /** @type {any} */ const ob = v.optimizeBudget == null ? { ok: true, value: 0 } : s.number({ min: 0, max: 1e12 })(v.optimizeBudget, "optimizeBudget");
  if (!ob.ok) return ob;
  const gender = s.string({ oneOf: ["male", "female", "any"] })(v.gender ?? "male", "gender"); if (!gender.ok) return gender;
  const pj = s.string({ max: 40 })(v.pieceJob ?? "usable", "pieceJob"); if (!pj.ok) return pj;
  /** @type {any} */ const share = v.resaleShare == null ? { ok: true, value: undefined } : s.number({ min: 0, max: 1 })(v.resaleShare, "resaleShare");
  if (!share.ok) return share;
  return { ok: true, value: { kb: kb.value, state: st.value, char: ch.value, budgets: b.value, extra: e.value, ways: v.ways === true, optimizeBudget: ob.value, gender: gender.value, pieceJob: pj.value, resaleShare: share.value } };
};

export const sinRoutes = createRouteTable()
  .add({
    method: "POST", path: "/api/sin/plan", limit: 8 * 1024 * 1024, body: BODY,
    summary: "Sin Builder planner in one request: { kb, state, char, gender, pieceJob, resaleShare, budgets[], extra[], ways, optimizeBudget } -> { base, plans[], points[], ways[], optimize } (steps, end state and totals only; at most 24 plans, 12 points, 2000 ways).",
    handler: async (req, res, c) => {
      if (running >= MAX_RUNNING) return c.send(req, res, 429, { error: "a planner search is already running; try again in a moment" });
      running++;
      const t0 = Date.now();
      try {
        const out = await planInWorker(BODY(c.body).value);
        return c.send(req, res, 200, { ...out, took_ms: Date.now() - t0 });
      } catch (e) {
        return c.send(req, res, /** @type {any} */ (e)?.status || 500, { error: String(/** @type {any} */ (e)?.message || e).slice(0, 200) });
      } finally { running--; }
    },
  });

export { runSinPlan };
