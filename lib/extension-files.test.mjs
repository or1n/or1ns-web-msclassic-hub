import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// The Chrome extension has no browser test yet: these checks catch the mistakes that broke it before (a script the manifest names but is missing,
// a tab without a pane, a script that does not parse, host permissions that grew).
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "chrome-extensions", "msclassic-market");
const have = existsSync(join(dir, "manifest.json"));
const read = (f) => readFileSync(join(dir, f), "utf8");
const readPanel = () => ["panel.js", "panel-view.js", "panel-scan.js", "panel-hunt.js", "panel-quick.js"].map(read).join("\n");   // the panel is split over these files (C7)

test("extension: every script the manifest names exists and parses", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  const files = new Set([m.background.service_worker, ...m.content_scripts.flatMap((c) => c.js)]);
  for (const f of files) { assert.ok(existsSync(join(dir, f)), `${f} is missing`); assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f); }
});
test("extension: host permissions stay on the sites the worker fetches and the local hub", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  const allowed = new Set(["https://cozy.markets/*", "https://meso.watch/*", "https://meowdb.com/*", "https://cdn.meowdb.com/*", "http://127.0.0.1:8770/*", "http://127.0.0.1/*"]);   // any port of this PC only: the hub can be moved (owner, 2026-12-28)
  for (const h of m.host_permissions) assert.ok(allowed.has(h), `new host permission ${h}: the owner decides (msclassic/AGENTS.md)`);
});
test("extension: every tab of SITE_LAYOUT has a pane and every pane a tab", { skip: !have }, () => {
  const src = readPanel(), core = read("core.js");
  const layout = /const SITE_LAYOUT = \[(.*?)\n  \];/s.exec(core)?.[1] || "";
  const tabs = new Set([...layout.matchAll(/tabs: \[(.*?)\], tools/gs)].flatMap((m) => [...m[1].matchAll(/\["(\w+)", "[^"]*"\]/g)].map((x) => x[1])));
  const panes = new Set([...src.matchAll(/data-pane="(\w+)"/g)].map((x) => x[1]));
  assert.ok(tabs.size >= 5, "SITE_LAYOUT tabs not found");
  for (const t of tabs) assert.ok(panes.has(t), `tab ${t} has no pane`);
  for (const p of panes) assert.ok(tabs.has(p), `pane ${p} has no tab`);
});
test("extension: the reader sites get the panel but never the job runner", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  for (const c of m.content_scripts.filter((x) => x.matches.some((u) => /kerning|g2g|nexon|classicrank/.test(u)))) assert.ok(!c.js.includes("jobs.js"), c.matches.join(","));
  assert.ok(m.content_scripts.some((c) => c.js.includes("panel.js") && c.matches.some((u) => /nexon/.test(u))), "nexon has no panel block");
});
test("extension: each site's own script runs only on that site (B2)", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  const own = { "site-cozy.js": "cozy.markets", "site-meowdb.js": "meowdb.com", "site-mesowatch.js": "meso.watch", "ids.js": "kerning.gg", "kerning.js": "kerning.gg", "g2g.js": "www.g2g.com", "nexon.js": "www.nexon.com", "classicrank.js": "classicrank.com" };
  for (const c of m.content_scripts) for (const [file, host] of Object.entries(own)) if (c.js.includes(file)) {
    assert.equal(c.matches.length, 1, `${file} must be listed for one site only`);
    assert.ok(c.matches[0].startsWith(`https://${host}/`), `${file} is listed for ${c.matches[0]}, not ${host}`);
  }
  for (const file of Object.keys(own)) assert.ok(m.content_scripts.some((c) => c.js.includes(file)), `${file} is not listed`);
  for (const c of m.content_scripts) assert.ok(!c.matches.some((u) => /\*:\/\/|<all_urls>|\/\/\*\./.test(u)), `wide match ${c.matches}`);
});
test("extension: every hub path the worker relays is used by a content script (no unused reach)", { skip: !have }, () => {
  const bg = read("background.js"), m = JSON.parse(read("manifest.json"));
  const scripts = [...new Set(m.content_scripts.flatMap((c) => c.js))].map(read).join("\n");
  const groups = [...bg.matchAll(/\^\\\/api\\\/\((.*?)\)(?:\(|\$)/g)].map((x) => x[1]);
  assert.ok(groups.length >= 3, "relay lists not found");
  for (const g of groups) for (const alt of g.split("|")) {
    const lit = alt.replaceAll("\\/", "/").split(/[\\[(]/)[0].replace(/\/$/, "");
    assert.ok(scripts.includes(`/api/${lit}`), `relay allows /api/${lit} but no content script uses it`);
  }
});
test("extension: the panel and the job runner load at document_idle, after the readers", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  for (const c of m.content_scripts) if (c.js.includes("panel.js") || c.js.includes("jobs.js")) assert.equal(c.run_at, "document_idle", c.matches.join(","));
  assert.ok(m.content_scripts.some((c) => c.js.includes("panel.js") && c.js.includes("jobs.js")), "panel.js and jobs.js are listed");
});
test("extension: the cozy poller and scan jobs ask the hub what it needs before reading", { skip: !have }, () => {
  const cozy = read("site-cozy.js"), jobs = read("jobs.js");
  assert.match(cozy, /MSC\.marks\("cozy\.markets", "prices"\)/);
  assert.doesNotMatch(cozy, /need\.skip\("(prices|sales)"/, "market data is never skipped");
  assert.doesNotMatch(cozy, /hubFresh/, "the poller never stops on or drops hub-fresh rows");
  assert.match(cozy, /skip\("places"/, "places are filed only when the hub lacks them");
  assert.match(cozy, /POLL_GAP_MS = 1200/);
  assert.match(jobs, /cozyPlan\("sales"/);
    const m = JSON.parse(read("manifest.json"));
  for (const c of m.content_scripts.filter((x) => x.js.includes("site-cozy.js"))) assert.ok(c.js.indexOf("need.js") >= 0, "need.js loads with the cozy reader");
});

// ---- incremental market data: nothing skipped, only newer rows sent ----
const pure = () => { const ctx = { globalThis: null, Date, Number, Math, Array, Set, Map }; ctx.globalThis = ctx; vm.runInNewContext(read("need.js"), ctx); return ctx.MSCPure; };
test("extension: market data is never skipped (no skip, cozyPlan keeps every id, meso list sends every row)", { skip: !have }, () => {
  for (const f of ["site-cozy.js", "site-mesowatch.js", "jobs.js"]) assert.doesNotMatch(read(f), /\.skip\("(prices|sales|listings|history)"/, f);
  assert.match(read("site-cozy.js"), /async function cozyPlan\(ds, ids\) \{ return \{ todo: ids, skipped: 0 \}; \}/);
  assert.doesNotMatch(read("jobs.js"), /only_missing\) \{/);
  assert.match(read("site-mesowatch.js"), /noAvg: true/);
});
test("pure helper: average-type prices are due when older than one hour, exactly one hour, or unmarked", { skip: !have }, () => {
  const P = pure(), now = Date.parse("2026-01-01T12:00:00Z");
  assert.equal(P.avgDue("2026-01-01T10:59:59Z", now), true);
  assert.equal(P.avgDue("2026-01-01T11:00:00Z", now), true, "exactly one hour is old");
  assert.equal(P.avgDue("2026-01-01T11:00:01Z", now), false);
  assert.equal(P.avgDue(null, now), true);
  assert.equal(P.avgDue(undefined, now), true);
  const pt = { usual: 5, trend: 2, listed: 3, sold: 4 };
  assert.equal(JSON.stringify(P.pointFor(pt, "2026-01-01T11:30:00Z", now)), JSON.stringify({ usual: null, trend: null, listed: 3, sold: 4 }));
  assert.equal(JSON.stringify(P.pointFor(pt, null, now)), JSON.stringify(pt));
});
test("pure helper: rowsSince in timestamp mode keeps equal times and everything newer", { skip: !have }, () => {
  const P = pure(), rows = [{ t: "2026-01-05" }, { t: "2026-01-04" }, { t: "2026-01-04" }, { t: "2026-01-03" }];
  assert.equal(P.rowsSince(rows, { ts: "2026-01-04" }, { tsOf: (r) => r.t }).length, 3);
  assert.equal(P.rowsSince(rows, { ts: "2026-01-06" }, { tsOf: (r) => r.t }).length, 0);
  assert.equal(P.rowsSince(rows, null, { tsOf: (r) => r.t }).length, 4, "no mark: everything");
  assert.equal(P.rowsSince([{ t: 1767571200 }], { ts: "2026-01-05T00:00:00Z" }, { tsOf: (r) => r.t }).length, 1, "seconds are understood");
});
test("pure helper: rowsSince in signature mode stops at the last row read (overlap kept); unknown signature reads everything", { skip: !have }, () => {
  const P = pure(), rows = [{ s: "d" }, { s: "c" }, { s: "b" }, { s: "a" }], sigOf = (r) => r.s;
  assert.equal(JSON.stringify(P.rowsSince(rows, { sig: "c" }, { sigOf }).map(sigOf)), JSON.stringify(["d", "c"]));
  assert.equal(JSON.stringify(P.rowsSince(rows, { sig: "d" }, { sigOf }).map(sigOf)), JSON.stringify(["d"]));
  assert.equal(P.rowsSince(rows, { sig: "zzz" }, { sigOf }).length, 4, "signature not found: read everything");
  const noTime = [{ s: "x", t: null }, { s: "y", t: "2026-01-01" }];
  assert.equal(P.rowsSince(noTime, { ts: "2026-02-01", sig: "x" }, { tsOf: (r) => r.t, sigOf }).length, 1, "a row without a time falls back to the signature");
  assert.equal(P.rowSig("2026-01-01", 5, null, 1, 2), "2026-01-01|5||1|2");
});
test("pure helper: a newest-first read stops at the first page that is all older (equal times read on), or holds the signature", { skip: !have }, () => {
  const P = pure(), tsOf = (r) => r.t;
  const pages = [[{ t: "2026-01-09" }, { t: "2026-01-08" }], [{ t: "2026-01-07" }, { t: "2026-01-06" }], [{ t: "2026-01-05" }], [{ t: "2026-01-04" }]];
  let read = 0; for (const p of pages) { read++; if (P.pageDone(p, { ts: "2026-01-06" }, { tsOf })) break; }
  assert.equal(read, 3, "page 2 holds the boundary time, page 3 is all older: read it (the overlap page) and stop");
  assert.equal(P.pageDone([{ t: "2026-01-06" }], { ts: "2026-01-06" }, { tsOf }), false, "equal time is not older");
  assert.equal(P.pageDone([{ s: "q" }, { s: "b" }], { sig: "b" }, { sigOf: (r) => r.s }), true);
  assert.equal(P.pageDone([{ s: "q" }], { sig: "b" }, { sigOf: (r) => r.s }), false);
  assert.equal(P.pageDone([{ s: "q" }], null, {}), false, "no mark: read everything");
  assert.equal(P.pageDone([], { ts: "2026-01-06" }, { tsOf }), true);
});
test("pure helper: history asks from the newest day minus the overlap; no mark asks for all", { skip: !have }, () => {
  const P = pure();
  assert.equal(P.sinceDay("2026-01-10"), "2026-01-08");
  assert.equal(P.sinceDay(null), null);
  assert.equal(P.sinceTs("2026-01-10T12:00:00Z"), "2026-01-10T10:00:00.000Z");
  assert.equal(P.daysBack("2026-01-10", Date.parse("2026-01-12T00:00:00Z")), 4);
  assert.equal(P.daysBack(null), null);
  assert.equal(P.OVERLAP_DAYS, 2); assert.equal(P.OVERLAP_HOURS, 2); assert.equal(P.AVG_REFRESH_S, 3600);
});

test("extension: the cozy and meso.watch readers ask the hub's source schedule before a poll and report after it", { skip: !have }, () => {
  const cozy = read("site-cozy.js"), meso = read("site-mesowatch.js"), bg = read("background.js");
  assert.match(cozy, /\/api\/source-state\?source=/);
  assert.match(cozy, /ok_now === false/);
  assert.match(cozy, /If-Modified-Since/);
  assert.match(cozy, /"\/api\/source-state", "POST"/);
  assert.match(cozy, /st\.intervalMs \|\| POLL_EVERY_MS/, "the fixed cadence stays as the fallback");
  assert.match(cozy, /POLL_GAP_MS = 1200/);
  assert.match(meso, /\/api\/source-state\?source=meso\.watch/);
  assert.match(meso, /"\/api\/source-state", "POST"/);
  assert.match(bg, /megaphone\|source-state\)/);
  assert.match(bg, /listing-flags\|source-state\)\$/);
});
test("pure helper: nxDays turns the site's daily aggregates into ledger days inside the missing ranges", { skip: !have }, () => {
  const P = pure();
  const json = { days: { all: [{ day: "2026-10-07", s50: 1200.4, sales: 3, volume: 5 }, { day: "2026-10-09", s50: 900, sales: 1, volume: 1 }, { day: "bad", s50: 5 }, { day: "2026-10-10", s50: 0 }] } };
  assert.deepEqual(JSON.parse(JSON.stringify(P.nxDays(json, [["2026-10-07", "2026-10-08"]]).map((d) => [d.day, d.price]))), [["2026-10-07", 1200]]);
  assert.equal(P.nxDays(json, null).length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(P.nxDays({ days: { all: { "2026-10-08": { s50: 7 } } } }, null).map((d) => d.day))), ["2026-10-08"]);
  assert.equal(P.nxDays(null, null).length, 0);
});
test("extension: the nx-history job reads only the ledger plan and posts only to the ledger capture", { skip: !have }, () => {
  const j = read("jobs.js"), b = read("background.js");
  assert.match(j, /job\.kind === "nx-history"/);
  assert.match(b, /ledger\\\/plan/); assert.match(b, /ledger\\\/capture/);
});

// ---- D8: extension jobs ----
test("D8 extension: the dock style is a file adopted as a constructed stylesheet, and the manifest policy has style-src 'self'", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json")), con = read("console.js"), bg = read("background.js");
  assert.match(m.content_security_policy.extension_pages, /style-src 'self'/);
  assert.ok(!/<style>/.test(con), "console.js still builds a <style> element");
  assert.ok(existsSync(join(dir, "console.css")) && read("console.css").includes(".box{"), "console.css is missing");
  assert.ok(/adoptedStyleSheets/.test(con) && /replaceSync/.test(con), "console.js does not adopt the sheet");
  assert.ok(/msc-css/.test(bg) && /msc-css/.test(con), "the worker and the dock must agree on msc-css");
  assert.ok(/msg\.name !== "console\.css"/.test(bg), "the worker may serve console.css only");
});
test("D8 extension: the list buttons read the site's list data, with the page links as the fallback", { skip: !have }, () => {
  const src = readPanel();
  const add = /onClick\("#pageAdd".*?\n    \}\);/s.exec(src)?.[0] || "", all = /onClick\("#listAll".*?\n    \}\);/s.exec(src)?.[0] || "";
  assert.ok(add.includes("/api/items?") && add.includes("itemsOnThisPage"), "+ Items on this page must ask the list API first");
  assert.ok(all.includes("listItems(params") && all.includes("walkListPages"), "Scan all pages must use the list API and keep the pager as the fallback");
  assert.ok(src.includes(">Scan all pages<") && src.includes(">+ Items on this page<"));
});
test("D8 extension: job kinds, equip-db options, stop, checkpoint and retry are wired to the hub", { skip: !have }, () => {
  const j = read("jobs.js");
  for (const kind of ["nx-snapshot", "nx-history", "scroll-data", "equip-db", "items-scan"]) assert.ok(j.includes(`job.kind === "${kind}"`), `no ${kind} job`);
  for (const opt of ["p.subs", "p.jobs", "p.max_level", "p.min_level", "p.resume", "p.only_missing"]) assert.ok(j.includes(opt), `equip-db option ${opt}`);
  assert.ok(j.includes("stop_requested") && j.includes("checkpoint:") && j.includes("/api/jobs/next") && j.includes("/api/jobs/missing-detail") && j.includes("/api/ledger/snapshot"));
});
test("D8 hub: new job kinds open on cozy.markets only; the job routes exist", async () => {
  const { jobOpenUrl } = await import("../routes-market-lib.mjs"), { jobRoutes } = await import("../routes-jobs.mjs");
  for (const kind of ["nx-snapshot", "nx-history", "scroll-data"]) assert.equal(jobOpenUrl({ id: "0123456789", kind, params: {} }), "https://cozy.markets/#msc-job=0123456789");
  const paths = jobRoutes.list().map((r) => r.method + " " + r.path);
  for (const want of ["GET /api/jobs/queue", "POST /api/jobs/next", "POST /api/jobs/missing-detail", "GET /api/captures"]) assert.ok(paths.includes(want), want);
  assert.ok(paths.some((p) => /stop$/.test(p)) && paths.some((p) => /retry$/.test(p)));
});

test("local content scripts run on this PC only, on any port so a moved hub is found", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  const local = m.content_scripts.filter((c) => c.matches.some((u) => /^http:\/\/(127\.0\.0\.1|localhost)/.test(u)));
  assert.ok(local.length, "the page channel on the hub pages is listed");
  for (const c of local) for (const u of c.matches) assert.match(u, /^http:\/\/(127\.0\.0\.1|localhost)\/\*$/, `${u} must be this PC`);
});

test("the extension moves to another port only when the hub it knows is gone and the new one answers like a hub", { skip: !have }, async () => {
  const box = { URL };
  box.globalThis = box;
  vm.runInNewContext(read("hub-find.js"), box);
  const { create, localPort } = /** @type {any} */ (box).MSCHub;
  const hub = { ok: true, json: async () => ({ build: "b", version: "1" }) };
  const run = async (up, page, saved = {}) => {
    const store = { get: async () => saved, set: async (o) => { Object.assign(saved, o); } };
    const f = create({ defaultOrigin: "http://127.0.0.1:8770", store, fetcher: async (url) => { const port = new URL(url).port; if (!up[port]) throw new Error("down"); return up[port]; } });
    const moved = await f.seen(page);
    return { moved, origin: f.origin(), at: f.at("http://127.0.0.1:8770/api/x"), saved };
  };
  const moved = await run({ 8871: hub }, "http://localhost:8871/wiki/");
  assert.equal(moved.moved, true);
  assert.equal(moved.at, "http://127.0.0.1:8871/api/x");
  assert.equal(moved.saved.hubPort, 8871);
  assert.equal((await run({ 8770: hub, 8871: hub }, "http://127.0.0.1:8871/")).moved, false, "the hub in use still answers");
  assert.equal((await run({ 8871: { ok: false } }, "http://127.0.0.1:8871/")).moved, false, "not a hub");
  assert.equal((await run({}, "http://127.0.0.1:8871/")).moved, false);
  assert.equal((await run({}, "http://127.0.0.1:8770/", { hubPort: 8871 })).origin, "http://127.0.0.1:8871", "the port is remembered");
  for (const url of ["http://example.com:8871/", "https://127.0.0.1:8871/", "http://127.0.0.1/", "http://10.0.0.2:8871/", "junk"]) assert.equal(localPort(url), null, url);
});
