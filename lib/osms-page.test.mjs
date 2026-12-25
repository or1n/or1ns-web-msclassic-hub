import { test } from "node:test";
import assert from "node:assert/strict";
import { calcFormula, osmsPage } from "./osms-page.mjs";

test("every formula of the page computes its own worked example", () => {
  const page = osmsPage();
  assert.match(page.credit, /CC BY 4\.0.*@Slash and @ohmi/);
  for (const f of page.formulas) {
    const r = calcFormula(f.id, f.example.input);
    assert.ok(r && "result" in r, f.id + " " + JSON.stringify(r));
  }
});
test("changed inputs give a new result", () => {
  assert.deepEqual(calcFormula("accuracy.avoid", { luk: 90, dex: 30 }), { result: 40 });
});
test("only known inputs of the right type and range are used", () => {
  for (const bad of [{ luk: "90" }, { luk: 1e99 }, { extra: 1 }, 5, []]) assert.ok("error" in calcFormula("accuracy.avoid", bad), JSON.stringify(bad));
  assert.ok("error" in calcFormula("accuracy.base", { job: "constructor" }));
  assert.equal(calcFormula("constructor", {}), null);
});
