// One name per stat. cozy.markets writes camelCase (reqDex, critRate, attackSpeed), meowdb snake_case and its own words
// (w_atk, upgrade_slots); std_stat is the one name both get. The raw `stat` column is kept: the apps still read it.
const STD = { w_atk: "watk", m_atk: "matk", w_def: "wdef", m_def: "mdef", crit_rate: "crit", critrate: "crit", cdmg: "crit_dmg", crit_damage: "crit_dmg", critdamage: "crit_dmg",
  upgrade_slots: "slots", req_pop: "req_fame", required_level: "req_level", avoidability: "avoid" };
export function stdStat(stat) {
  const s = String(stat || "");
  if (!s || s.length > 60) return null;   // the long ones are page text read as a stat name by mistake
  const m = /^range_(.+)_(min|max)$/.exec(s);
  if (m) { const base = stdStat(m[1]); return base ? `range_${base}_${m[2]}` : null; }
  const snake = s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return STD[snake] ?? snake;
}

