import { withImmediateTx } from "./lib/sql.mjs";
import { markCleared } from "./lib/rate-limits.mjs";
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { freshPace, nextPace } from "./lib/pace.mjs";
import { getState, recordPoll, validSource } from "./lib/source-state.mjs";
import { writeFile, mkdir } from "node:fs/promises";
import { keepLegacyBody, needs, noBody } from "./lib/legacy-body.mjs";
import { join } from "node:path";
import { upsertItems, insertPricePoints, nameKey } from "./lib/db.mjs";
import { categoryFor } from "./lib/categories.mjs";
import { setPref } from "./lib/prefs-file.mjs";
import { refreshWorn, saveFashionPage } from "./lib/classicrank.mjs";
import { saveMegaphone } from "./lib/megaphone.mjs";
import { fileMegaphoneFeed } from "./lib/megaphone-feed.mjs";
import { readVersioned, writeVersioned } from "../../../shared/node/versioned-json.mjs";
import { suiteRoot } from "../../../shared/node/userdir.mjs";
import { paces, savePaces, STATE_LOCKS, PREF_KEYS, PREF_VALUE_MAX, PNG, nameToId } from "./routes-market-lib.mjs";
import { marketRoutes, marketWriteRoutes } from "./routes-market-core.mjs";
import { marketGetRoutes } from "./routes-market-read.mjs";
import { marketPostRoutes } from "./routes-market-write.mjs";
import { jobRoutes } from "./routes-jobs.mjs";
import { priceRoutes } from "./routes-price.mjs";
export * from "./routes-market-lib.mjs";
export { marketRoutes, marketWriteRoutes, marketGetRoutes, marketPostRoutes };

const appstateFile = (app) => join(suiteRoot("MSClassicSuite"), "hub-user", "appstate", String(app || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40) + ".json");
const readState = (app) => readVersioned(appstateFile(app), { schema: 1, fallback: {} });   // version 0 (a flat object) reads as version 1 unchanged
const ICON_LIMIT = 1024 * 1024;

// Moved POST routes and their byte limits, for keepLegacyBody (0: no body).
/** @type {Array<[string | RegExp, number]>} */
const MOVED = [["/api/megaphone/feed", ICON_LIMIT], ["/api/classicrank/refresh", 0], ["/api/pace", 4096], ["/api/source-state", 4096]];

marketPostRoutes
  .add({ method: "POST", path: "/api/megaphone/feed", summary: "Megaphone feed rows read by the extension: { world?, rows: [...] }.", limit: ICON_LIMIT, body: needs((b) => Array.isArray(b.rows), "expected { world?, rows: [...] }"), handler: (req, res, c) => c.send(req, res, 200, fileMegaphoneFeed(c.db, c.body)) })
  .add({ method: "POST", path: "/api/classicrank/refresh", summary: "Read the worn Cash Shop items from ClassicRank again (?force=1 reads even when fresh).", limit: 1024, body: noBody, handler: async (req, res, c) => c.send(req, res, 200, await refreshWorn(c.db, { force: c.url.searchParams.get("force") === "1" })) })
  // The extension's learned pace per site (lib/pace.mjs). GET gives it; POST { host, kind, status } reports one answer and gives
  // the new pace back. Kept in memory and saved to data/pace.json, so what it learned stays.
  .add({ method: "POST", path: "/api/pace", summary: "Report one answer of a site { host, kind: ok | limit | error, status? } and get its new pace.", limit: 4096, body: needs((b) => typeof b.host === "string" && ["ok", "limit", "error"].includes(b.kind), "host and kind (ok, limit, error) required"), handler: async (req, res, c) => {
    const { send, db, body: b } = c;
    const all = await paces(), h = b.host.slice(0, 80);
    all[h] = nextPace(freshPace(all[h], Date.now(), h), b.kind, b.status ?? null, Date.now(), Math.min(864e5, Number(b.wait_ms) || 0), { parallel: b.parallel, ms: b.ms }); savePaces();
    if (b.kind === "ok") { try { markCleared(db, h); } catch (e) { console.warn("[rate-limits]", e.message); } }
    return send(req, res, 200, { host: h, pace: all[h] });
  } })
  // Per-source poll state: GET ?source= says when the source may be read again (ok_now, next_ok_at) with its validators; POST records one poll result and returns the next interval.
  .add({ method: "POST", path: "/api/source-state", summary: "Record one poll of a source { source, status, etag?, last_modified?, changed?, retry_after_s? } and get the next interval.", limit: 4096, body: needs((b) => validSource(b.source) && Number.isFinite(Number(b.status)), "source and status required"), handler: (req, res, c) => {
    const b = c.body;
    return c.send(req, res, 200, recordPoll(c.db, { source: b.source, status: Number(b.status), etag: b.etag, last_modified: b.last_modified, changed: b.changed, retry_after_s: Number(b.retry_after_s) || 0 }));
  } });

marketGetRoutes
  // Every app's saved state, in one place (shared/js/central-store.mjs keeps each app's localStorage keys in step with this)
  .add({ method: "GET", path: "/api/appstate", summary: "One app's saved state: ?app=.", handler: (req, res, c) => { const app = c.url.searchParams.get("app"); if (!app) return c.send(req, res, 400, { error: "app required" }); return c.send(req, res, 200, { app, state: readState(app) }); } })
  .add({ method: "GET", path: "/api/pace", summary: "The learned pace per site (?host= for one).", handler: async (req, res, c) => {
    const host = String(c.url.searchParams.get("host") || "").slice(0, 80), all = await paces();
    return c.send(req, res, 200, host ? { host, pace: freshPace(all[host], Date.now(), host) } : all);
  } })
  .add({ method: "GET", path: "/api/source-state", summary: "When a source may be read again, with its validators: ?source=.", handler: (req, res, c) => { const src = c.url.searchParams.get("source") || ""; return validSource(src) ? c.send(req, res, 200, getState(c.db, src)) : c.send(req, res, 400, { error: "source required" }); } });

export async function routeMarket(req, res, p, url, { db, DATA, send, readBody }) {
  const json = async () => { try { return parseJsonSafe(await readBody(req)); } catch { return null; } };
  keepLegacyBody(req, p, readBody, MOVED);
  if (await jobRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await priceRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketWriteRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketGetRoutes.dispatch(req, res, p, { db, DATA, send, url }) || await marketPostRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;

  // Cash Shop insights: worn (ClassicRank), totals ever listed / sold, volume, NX rate, crates, prediction and buy/hold/sell per item
  if (req.method === "POST" && p === "/api/classicrank/page") { const b = await json(); if (!b?.html || !b?.url) return send(req, res, 400, { error: "expected { url, html }" }); return send(req, res, 200, saveFashionPage(db, b)); }
  if (req.method === "POST" && p === "/api/megaphone") { const b = await json(); if (!b?.text) return send(req, res, 400, { error: "expected { url, text }" }); return send(req, res, 200, saveMegaphone(db, b)); }
  // Price points from a list page (usual price, listed, sold, trend, last seen). Partial reads are fine.
  if (req.method === "POST" && p === "/api/price-points") {
    const body = await json();
    if (!body || !Array.isArray(body.points) || !body.source) return send(req, res, 400, { error: "expected { source, points: [...] }" });
    const ctx = body.context || {};
    const capturedAt = body.captured_at || new Date().toISOString();
    // A site without our item ids (meso.watch) sends names: they are matched to the same items by name, so both sites
    // fill one item. Nothing new is created from it and the item's own usual price is not overwritten; the price point
    // keeps its source, and /api/prices/list?source=any picks the newest per item.
    if (body.source !== "cozy.markets") {
      const byName = nameToId(db);
      let unmatched = 0; const unmatchedNames = [];
      for (const x of body.points) if (!Number.isInteger(Number(x.id)) || Number(x.id) <= 0) { const id = byName.get(nameKey(x.name)); if (id) x.id = id; else { unmatched++; if (unmatchedNames.length < 20) unmatchedNames.push(String(x.name ?? "").slice(0, 120)); } }
      const n = insertPricePoints(db, { source: body.source, capturedAt, context: ctx, jobId: body.job_id, points: body.points });
      return send(req, res, 200, { ok: true, saved: n, unmatched, unmatched_names: unmatchedNames });
    }
    upsertItems(db, body.points.filter((x) => Number.isInteger(Number(x.id))).map((x) => ({
      id: Number(x.id), name: x.name, site_category: ctx.category ?? null, site_sub: ctx.sub ?? null,
      category: categoryFor({ siteCategory: ctx.category, siteSub: ctx.sub, name: x.name }),
      usual: x.usual ?? null, icon_source: x.icon ?? null, source: body.source, crate: x.crate ?? ctx.crate ?? null,
    })));
    if (ctx.job && ctx.category === "Equip") { const setJob = db.prepare("UPDATE items SET job = ? WHERE id = ?"); withImmediateTx(db, () => { for (const x of body.points) if (Number.isInteger(Number(x.id))) setJob.run(String(ctx.job), Number(x.id)); }); }
    const n = insertPricePoints(db, { source: body.source, capturedAt, context: ctx, jobId: body.job_id, points: body.points });
    return send(req, res, 200, { ok: true, saved: n });
  }

  // Settings that follow you across apps. Only a fixed list of keys is accepted.
  // Every app's saved state, in one place (shared/js/central-store.mjs keeps each app's localStorage keys in step with this)
  if (p === "/api/appstate") {
    if (req.method === "POST") {
      const b = await json(); if (!b?.app || typeof b.key !== "string") return send(req, res, 400, { error: "expected { app, key, value }" });
      if (b.value != null && String(b.value).length > 5e6) return send(req, res, 413, { error: "value too large" });   // never cut: a cut value is broken JSON
      // one write at a time per app, so two keys saved at once cannot overwrite each other
      const f = appstateFile(b.app), prev = STATE_LOCKS.get(f) || Promise.resolve();
      const next = prev.then(async () => { const st = readState(b.app); if (b.value == null) delete st[b.key]; else st[b.key] = String(b.value); await writeVersioned(f, st, 1); });
      STATE_LOCKS.set(f, next.catch(() => {})); await next;
      return send(req, res, 200, { ok: true });
    }
  }
  if (req.method === "POST" && p === "/api/prefs") {
    const body = await json();
    if (!body || !PREF_KEYS.has(body.key)) return send(req, res, 400, { error: "unknown preference" });
    if (JSON.stringify(body.value ?? null).length > PREF_VALUE_MAX) return send(req, res, 413, { error: "preference value too large" });
    setPref(body.key, body.value);
    return send(req, res, 200, { ok: true });
  }




  // Everything the extension logs (every request with its status, time and headers, every step, error and pace change), one JSON
  // line each in web-apps/data/logs/extension-YYYY-MM-DD.jsonl, to read when working on it.
  // Sites that told us to slow down (HTTP 429): kept so the apps can show a notice.
  // Ids from other sites, per source (game ids from kerning.gg / msclassicfashion.com ...).

  return null;
}
