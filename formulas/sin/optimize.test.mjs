import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { computeBuild, SLOT_ORDER } from "./build.mjs";
import { optimizeBuild, stateFor, cheapestFor, damageModel } from "./optimize.mjs";
const kb = JSON.parse(await readFile(new URL("../../data/knowledge/sin.json", import.meta.url), "utf8"));
const close = (a, b, m, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${m}: ${a} != ${b}`);

// 1) the quick damage model is computeBuild's damage
{
  const st = { equips: { claw: { item: "steel-slain-clean-34", scrolls: { lesser: 3, greater: 4 }, scrollStat: "watk" }, gloves: kb.items.find((i) => i.slot === "gloves") ? { item: kb.items.find((i) => i.slot === "gloves").id } : undefined }, stars: { id: "wolbi", sets: 5 } };
  if (!st.equips.gloves) delete st.equips.gloves;
  const b = computeBuild(kb, st);
  const m = damageModel(kb, st);
  const g = b.parts.reduce((a, p) => ({ ...a, luk: a.luk + p.luk, str: a.str + p.str }), { luk: 0, str: 0 });
  const dexFree = b.parts.filter((p) => ["earring", "cape", "overall", "shoes"].includes(p.slot)).reduce((a, p) => a + p.dex, 0), dexReq = b.parts.filter((p) => !["earring", "cape", "overall", "shoes"].includes(p.slot)).reduce((a, p) => a + p.dex, 0);
  const critRate = b.critRate - (kb.character.base_crit_rate ?? 0), critDmg = b.critDmg - (kb.character.base_crit_dmg ?? 0);
  close(m.avg({ watk: b.watk, luk: g.luk, str: g.str, dexFree, dexReq, critRate, critDmg }), b.avg, "quick damage equals computeBuild");
}

// 2) a tiny market, searched by brute force and by the optimiser
{
  const items = kb.items.filter((i) => (i.slot === "claw" || i.slot === "gloves") && i.price != null && i.slots != null).slice(0, 4);
  const small = { ...kb, items };
  assert.ok(items.some((i) => i.slot === "claw") && items.length >= 2, "have a few items");
  const state = { equips: {}, stars: undefined };
  const budget = 8_000_000;
  const res = optimizeBuild(small, state, { budget });
  assert.ok(res.best, "a build fits");
  // brute force: every claw/gloves choice (none, or each item with 0..slots of one scroll type)
  const TIERS = ["lesser", "intermediate", "greater", "chaos"];
  const options = (slot) => {
    const out = [{ equips: {} }];
    for (const it of small.items.filter((i) => i.slot === slot)) {
      out.push({ equips: { [slot]: { item: it.id, scrolls: {} } } });
      for (const stat of small.scroll_stats[slot] || []) for (const tier of TIERS) for (let k = 1; k <= (it.slots || 0); k++) out.push({ equips: { [slot]: { item: it.id, scrolls: { [tier]: k }, scrollStat: stat } } });
    }
    return out;
  };
  let bestAvg = 0, bestCost = 0;
  for (const a of options("claw")) for (const b of options("gloves")) {
    const s = { equips: { ...a.equips, ...b.equips }, stars: undefined };
    const r = computeBuild(small, s);
    if (r.missing.length === 0 && r.cost.total <= budget && r.avg > bestAvg) { bestAvg = r.avg; bestCost = r.cost.total; }
  }
  const v = computeBuild(small, stateFor(small, state, res.best));
  assert.ok(res.best.avg >= bestAvg - 1e-6 * bestAvg - 1e-6, `optimiser (${res.best.avg}) at least matches brute force (${bestAvg}) with single scroll types; it may do better with mixed tiers`);
  close(v.avg, res.best.avg, "the build re-computed with computeBuild has the damage the search said", 1e-6);
  close(v.cost.total, res.best.cost, "and the cost", 1e-6);
  void bestCost;
}

// 3) the real knowledge base: a frontier that makes sense
{
  const state = { equips: { claw: { item: "steel-slain-clean-34", scrolls: {} } }, stars: { id: "wolbi", sets: 5 } };
  const t0 = Date.now();
  const res = optimizeBuild(kb, state, { budget: 20_000_000 });
  const ms = Date.now() - t0;
  assert.ok(ms < 20000, "fast enough: " + ms + " ms");
  assert.ok(res.frontier.length > 3);
  for (let i = 1; i < res.frontier.length; i++) { assert.ok(res.frontier[i].cost >= res.frontier[i - 1].cost && res.frontier[i].avg > res.frontier[i - 1].avg); }
  assert.ok(res.best.cost <= 20_000_000 + 1);
  const cur = computeBuild(kb, state);
  assert.ok(res.best.avg >= cur.avg - 1e-9, "never worse than what you wear");
  assert.ok(res.best.low <= res.best.avg + 1e-9 && res.best.sd >= 0);
  const v = computeBuild(kb, stateFor(kb, state, res.best));
  close(v.avg, res.best.avg, "verified with computeBuild on the real data", 1e-6);
  const mid = cheapestFor(res.frontier, (cur.avg + res.best.avg) / 2);
  assert.ok(mid && mid.cost <= res.best.cost, "the cheapest build for a damage level");
  console.log("optimizer: " + res.frontier.length + " frontier builds in " + ms + " ms; best " + Math.round(res.best.avg) + " for " + Math.round(res.best.cost));
}
console.log("optimize: ok");
