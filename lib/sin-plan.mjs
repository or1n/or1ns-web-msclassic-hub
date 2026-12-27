// The Sin Builder's planner searches, run on the hub (ROADMAP B9): the page sends the whole build (knowledge base, state, character, budgets)
// and gets the finished plans back in one answer. The numbers come from the same modules the page used to import
// (formulas/sin/build.mjs, optimize.mjs), so they are identical; this file only strings the calls together and picks the declared fields.
import { computeBuild, suggestUpgrades, cloneState, RESALE } from "../formulas/sin/build.mjs";
import { optimizeBuild } from "../formulas/sin/optimize.mjs";
import { makeCanWear } from "../formulas/sin/wear.mjs";
import { prepare, slotsOf } from "./sin-state.mjs";

export const LIMITS = { budgets: 24, extra: 12, maxSteps: 60, waysLimit: 2000 };
const num0 = (v) => (Number.isFinite(v) ? v : 0);
const STEP_FIELDS = ["label", "cost", "gain", "kind", "slot", "item", "star", "stat", "tier", "count", "scrollName", "buys", "deltas"];
const pickStep = (t) => Object.fromEntries(STEP_FIELDS.map((k) => [k, t[k]]));
/** The part of a computeBuild result the planner pages draw. */
const slimBuild = (b) => ({ avg: b.avg, watk: b.watk, cost: { total: b.cost.total } });

/** Keep taking the best affordable upgrade until the budget is spent (was planForAsync in the page). */
export function planFor({ kb, state, budget, canWear, maxSteps = 30 }) {
  const start = computeBuild(kb, state);
  let cur = cloneState(state), spent = start.cost.total;
  const steps = [];
  for (let i = 0; i < maxSteps; i++) {
    const left = budget + num0(state.credit) - spent;   // money from gear you already sold counts, as the page's "left" does
    if (left <= 0) break;
    const top = suggestUpgrades(kb, cur, { budgetLeft: left, limit: 1, canWear }).suggestions[0];
    if (!top) break;
    steps.push(pickStep(top));
    spent += top.cost;
    cur = top.next;
  }
  return { budget, steps, spent, state: cur, end: slimBuild(computeBuild(kb, cur)), slots: slotsOf(kb, cur) };
}

/**
 * @param {{ kb: any, state: any, char: any, pieceJob?: string, gender?: string, resaleShare?: number, budgets?: number[], extra?: number[],
 *   ways?: boolean, optimizeBudget?: number }} input
 * budgets: a plan (steps, end state) for each; extra: only the damage reached (the budget curve); ways: every way to add damage; optimizeBudget: whole-build search.
 */
export function runSinPlan(input) {
  const { kb } = input;
  const { state, char } = prepare(input);
  const prevShare = RESALE.share;
  if (input.resaleShare > 0.3 && input.resaleShare <= 1) RESALE.share = input.resaleShare;
  try {
    const canWear = makeCanWear(kb, { char, pieceJob: input.pieceJob, gender: input.gender }, state);
    const base = computeBuild(kb, state);
    const out = { base: { ...slimBuild(base), slots: slotsOf(kb, state) } };
    out.plans = (input.budgets || []).slice(0, LIMITS.budgets).map((b) => planFor({ kb, state, budget: b, canWear }));
    out.points = (input.extra || []).slice(0, LIMITS.extra).map((b) => ({ budget: b, avg: planFor({ kb, state, budget: b, canWear, maxSteps: 40 }).end.avg }));
    if (input.ways) {
      const budgetLeft = Math.max(0, num0(state.budget) + num0(state.credit) - base.cost.total);   // over budget: nothing is affordable
      out.ways = suggestUpgrades(kb, state, { budgetLeft, limit: LIMITS.waysLimit, canWear }).suggestions.map(({ next, ...w }) => w);
    }
    if (input.optimizeBudget > 0) {
      const res = optimizeBuild(kb, state, { budget: input.optimizeBudget, canWear });
      const slim = (f) => ({ cost: f.cost, avg: f.avg, low: f.low, sd: f.sd, picks: f.picks });
      out.optimize = { current: res.current, best: res.best ? slim(res.best) : null, frontier: res.frontier.map(slim) };
    }
    return out;
  } finally { RESALE.share = prevShare; }
}
