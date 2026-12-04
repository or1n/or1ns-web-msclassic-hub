import assert from "node:assert/strict";
import { parsePriceChart } from "../lib/meowdb-chart.mjs";
// the chart of meowdb item 82 as it was on 28 Nov 2026 (shortened to the parts that carry numbers)
const html = `<svg width="639" height="220" viewBox="0 0 639 220" role="img" aria-label="Daily median, Last 30 days"><g><line class="fm-pub-grid" x1="8" x2="575" y1="23.5483870967742" y2="23.5483870967742"></line><text class="fm-pub-axis" x="581" y="27.5483870967742">130k</text></g><g><line class="fm-pub-grid" x1="8" x2="575" y1="80" y2="80"></line><text class="fm-pub-axis" x="581" y="84">79.5k</text></g><g><line class="fm-pub-grid" x1="8" x2="575" y1="136.4516129032258" y2="136.4516129032258"></line><text class="fm-pub-axis" x="581" y="140.4516129032258">29k</text></g><path class="fm-pub-band" d="M8.0,118.6L246.7,120.0L545.2,122.9L575.0,23.5L575.0,136.5L545.2,134.8L246.7,120.5L8.0,118.6Z"></path><rect class="fm-pub-vol" x="1" width="14" y="193.29" height="4.7"></rect><rect class="fm-pub-vol" x="568" width="14" y="158" height="40"></rect><path class="fm-pub-line" d="M8.0,118.6L246.7,120.2L545.2,126.8L575.0,96.2"></path><text class="fm-pub-axis" x="8" y="214" text-anchor="start">Nov 9</text><text class="fm-pub-axis" x="246.73" y="214" text-anchor="middle">Nov 17</text><text class="fm-pub-axis" x="545.16" y="214" text-anchor="middle">Nov 27</text><text class="fm-pub-axis" x="575" y="214" text-anchor="end">Nov 28</text></svg>`;
const c = parsePriceChart(html, { year: 2026, capturedAt: "2026-11-28T12:00:00Z" });
assert.equal(c.rows.length, 4);
assert.equal(c.rows[3].day, "2026-11-28");
assert.ok(Math.abs(c.rows[3].median - 65000) < 600, "the page says 65k for Nov 28, got " + c.rows[3].median);
assert.equal(c.rows[0].day, "2026-11-09");
assert.ok(c.rows[3].high > c.rows[3].low && Math.abs(c.rows[3].high - 130000) < 1500 && Math.abs(c.rows[3].low - 29000) < 1500, "typical range 29k - 130k");
console.log("meowdb-chart: passed");
