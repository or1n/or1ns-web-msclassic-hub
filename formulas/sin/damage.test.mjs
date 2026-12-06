import assert from "node:assert/strict";
import { starDamage, baseDex } from "./damage.mjs";
import { ageDays, freshness } from "./freshness.mjs";

// Workbook check: Plan tab, budget 10M row (B14 unit values): W.ATK 66, LUK 234, STR+DEX 59, crit 25%, crit dmg 58%.
// Workbook cells: I14 = 428.637 (min), J14 = 530.64 (max), K14 = 549.1860825 (avg).
const r = starDamage({ wAtk: 66, luk: 234, strDex: 59, attackPower: 30, crit: 0.25, critDmg: 0.58 });
assert.ok(Math.abs(r.min - 428.637) < 1e-6, `min ${r.min}`);
assert.ok(Math.abs(r.max - 530.64) < 1e-6, `max ${r.max}`);
assert.ok(Math.abs(r.avg - 549.1860825) < 1e-6, `avg ${r.avg}`);

// Workbook check: Plan tab, budget 1M row: W.ATK 55, LUK 210, STR+DEX 54, crit 22%, crit dmg 58%: avg K5 = 414.6678525.
const r1 = starDamage({ wAtk: 55, luk: 210, strDex: 54, attackPower: 30, crit: 0.22, critDmg: 0.58 });
assert.ok(Math.abs(r1.avg - 414.6678525) < 1e-6, `1M avg ${r1.avg}`);

assert.throws(() => starDamage({ wAtk: -1, luk: 0, strDex: 0 }));

// DEX rule (Notes): claw needs 50, clothes need 40, no-req items come first.
assert.equal(baseDex({}), 50);
assert.equal(baseDex({ gearDexFree: 20 }), 30);
assert.equal(baseDex({ gearDexFree: 45 }), 5);

// Freshness: days since an import, in whole days, never negative.
const now = Date.parse("2026-12-03T12:00:00Z");
assert.equal(ageDays("2026-11-26T12:00:00Z", now), 7);
assert.equal(ageDays("2026-12-05T00:00:00Z", now), 0);
assert.equal(ageDays("not a date", now), null);
assert.equal(freshness("2026-11-26T12:00:00Z", now).label, "7 days old");

console.log("damage tests passed");
