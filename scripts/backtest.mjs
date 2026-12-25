// Backtest on saved files only (never the database): data/cash-portfolio-market/history.json (daily typical prices).
// node scripts/backtest.mjs [--history <file>] [--out <file>]. Writes the report as JSON and prints a table.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { backtest } from "../lib/backtest.mjs";
import { median } from "../lib/stats.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : d; };
const file = arg("history", join(here, "..", "data", "cash-portfolio-market", "history.json"));
const out = arg("out", join(here, "..", "data", "reference", "backtest.json"));

const byItem = new Map();
for (const s of JSON.parse(readFileSync(file, "utf8")).snapshots || []) {
  const day = Math.floor(Date.parse(s.taken_at.slice(0, 10) + "T00:00:00Z") / 864e5);
  for (const i of s.items || []) if (i.typical > 0) { const m = byItem.get(i.name) || byItem.set(i.name, new Map()).get(i.name); (m.get(day) || m.set(day, []).get(day)).push(i.typical); }
}
const series = new Map([...byItem].map(([name, days]) => [name, [...days].sort((a, b) => a[0] - b[0]).map(([day, v]) => ({ day, price: median(v) }))]));
const report = { made_at: new Date().toISOString(), source: "cash-portfolio-market/history.json (Cash Shop items, daily typical price)", days: null, ...backtest(series) };
report.days = report.last - report.first + 1;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
console.log(`items ${report.items}, ${report.days} calendar days -> ${out}`);
for (const [h, r] of Object.entries(report.horizons)) {
  if (!r.n) { console.log(`horizon ${h}: ${r.note}`); continue; }
  console.log(`horizon ${h} d: ${r.n} cases, ${r.origins} origins`);
  for (const [m, x] of Object.entries(r.models)) console.log(`  ${m.padEnd(8)} mae ${x.mae.toFixed(4)} mdae ${x.mdae.toFixed(4)} rel ${x.relMae.toFixed(3)} win ${x.winShare ?? "-"} cover ${x.coverage80 == null ? "-" : x.coverage80.toFixed(2)} answered ${x.answered.toFixed(2)} ${x.pass ? "PASS" : ""}`);
}
