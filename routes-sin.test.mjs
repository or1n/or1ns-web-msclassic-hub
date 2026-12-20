import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { computeBuild, suggestUpgrades, cloneState } from "./formulas/sin/build.mjs";
import { optimizeBuild } from "./formulas/sin/optimize.mjs";
import { makeCanWear } from "./formulas/sin/wear.mjs";
import { runSinPlan } from "./lib/sin-plan.mjs";
import { planInWorker, sinRoutes } from "./routes-sin.mjs";

const kb = JSON.parse(await readFile(new URL("./data/knowledge/sin.json", import.meta.url), "utf8"));
const claw = kb.items.find((i) => i.slot === "claw" && i.price != null);
const state = { budget: 6_000_000, equips: claw ? { claw: { item: claw.id, scrolls: {}, owned: true } } : {}, character: {} };
const char = { ...kb.character, level: 60, baseInt: 4 };
const wire = (x) => JSON.parse(JSON.stringify(x));

// the page's own composition (what planner-view.mjs did before B9), used as the golden reference
function oldPlan(budget, maxSteps = 30) {
  const canWear = makeCanWear(kb, { char, pieceJob: "usable", gender: "male" }, state);
  let cur = cloneState(state), spent = computeBuild(kb, state).cost.total; const steps = [];
  for (let i = 0; i < maxSteps; i++) {
    if (budget - spent <= 0) break;
    const top = suggestUpgrades(kb, cur, { budgetLeft: budget - spent, limit: 1, canWear }).suggestions[0];
    if (!top) break;
    steps.push(top); spent += top.cost; cur = top.next;
  }
  return { steps, spent, cur, end: computeBuild(kb, cur) };
}

test("plans, ways and the whole-build search equal the in-page modules, through the worker and JSON", async () => {
  const input = { kb, state, char, gender: "male", pieceJob: "usable", budgets: [2e6, 8e6], extra: [4e6], ways: true, optimizeBudget: 6e6 };
  const got = wire(await planInWorker(input));
  const canWear = makeCanWear(kb, { char, pieceJob: "usable", gender: "male" }, state);
  for (const [i, b] of [2e6, 8e6].entries()) {
    const o = oldPlan(b);
    assert.deepEqual(got.plans[i].steps.map((s) => [s.label, s.cost, s.gain]), wire(o.steps.map((s) => [s.label, s.cost, s.gain])));
    assert.equal(got.plans[i].spent, o.spent);
    assert.equal(got.plans[i].end.avg, o.end.avg);
    assert.deepEqual(got.plans[i].state, wire(o.cur));
  }
  assert.equal(got.points[0].avg, oldPlan(4e6, 40).end.avg);
  const base = computeBuild(kb, state);
  const ways = suggestUpgrades(kb, state, { budgetLeft: Math.max(0, state.budget - base.cost.total) || state.budget, limit: 2000, canWear }).suggestions;
  assert.equal(got.ways.length, ways.length);
  assert.deepEqual(got.ways.map((w) => [w.label, w.cost, w.gain, w.perMillion]), wire(ways.map((w) => [w.label, w.cost, w.gain, w.perMillion])));
  assert.ok(got.ways.every((w) => !("next" in w)));
  const opt = optimizeBuild(kb, state, { budget: 6e6, canWear });
  assert.equal(got.optimize.best?.avg ?? null, opt.best?.avg ?? null);
  assert.deepEqual(got.optimize.frontier.map((f) => [f.cost, f.avg]), wire(opt.frontier.map((f) => [f.cost, f.avg])));
  assert.deepEqual(got.optimize.current, opt.current);
});

test("runSinPlan restores the resale share it borrowed", () => {
  runSinPlan({ kb, state, char, budgets: [1e6], resaleShare: 0.8 });
  return import("./formulas/sin/build.mjs").then((m) => assert.equal(m.RESALE.share, 1));
});

function post(body) {
  return new Promise((resolve) => {
    const out = {};
    const req = Object.assign(Object.create(null), { method: "POST", url: "/api/sin/plan", headers: {}, bodyPromise: Promise.resolve(JSON.stringify(body)) });
    sinRoutes.dispatch(req, {}, "/api/sin/plan", { send: (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); } }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
test("route: bad shapes are 400, a good request is 200", async () => {
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ kb: { items: [] }, state: {}, char: {} })).status, 400);
  assert.equal((await post({ kb, state, char, budgets: new Array(25).fill(1) })).status, 400);
  const ok = await post({ kb, state, char, budgets: [1e6] });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.plans.length, 1);
});
