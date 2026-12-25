import { withImmediateTx } from "./lib/sql.mjs";
import { markCleared } from "./lib/rate-limits.mjs";
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { freshPace, nextPace } from "./lib/pace.mjs";
import { getState, recordPoll, validSource } from "./lib/source-state.mjs";
import { writeFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { upsertItems, insertPricePoints, nameKey } from "./lib/db.mjs";
import { categoryFor } from "./lib/categories.mjs";
import { setPref } from "./lib/prefs-file.mjs";
import { refreshWorn, saveFashionPage } from "./lib/classicrank.mjs";
import { saveMegaphone } from "./lib/megaphone.mjs";
import { fileMegaphoneFeed } from "./lib/megaphone-feed.mjs";
import { readVersioned, writeVersioned } from "../../../shared/node/versioned-json.mjs";
import { suiteRoot } from "../../../shared/node/userdir.mjs";
import { paces, savePaces, STATE_LOCKS, PREF_KEYS, isPng, PREF_VALUE_MAX, BULK_ICON_MAX, PNG, imageExt, nameToId, addMeowdbMissing } from "./routes-market-lib.mjs";
import { marketRoutes, marketWriteRoutes } from "./routes-market-core.mjs";
import { marketGetRoutes } from "./routes-market-read.mjs";
import { marketPostRoutes } from "./routes-market-write.mjs";
import { jobRoutes } from "./routes-jobs.mjs";
import { priceRoutes } from "./routes-price.mjs";
export * from "./routes-market-lib.mjs";
export { marketRoutes, marketWriteRoutes, marketGetRoutes, marketPostRoutes };

export async function routeMarket(req, res, p, url, { db, DATA, send, readBody }) {
  const json = async () => { try { return parseJsonSafe(await readBody(req)); } catch { return null; } };
  if (await jobRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await priceRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketWriteRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketGetRoutes.dispatch(req, res, p, { db, DATA, send, url }) || await marketPostRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;

  // Cash Shop insights: worn (ClassicRank), totals ever listed / sold, volume, NX rate, crates, prediction and buy/hold/sell per item
  if (req.method === "POST" && p === "/api/classicrank/page") { const b = await json(); if (!b?.html || !b?.url) return send(req, res, 400, { error: "expected { url, html }" }); return send(req, res, 200, saveFashionPage(db, b)); }
  if (req.method === "POST" && p === "/api/megaphone") { const b = await json(); if (!b?.text) return send(req, res, 400, { error: "expected { url, text }" }); return send(req, res, 200, saveMegaphone(db, b)); }
  if (req.method === "POST" && p === "/api/megaphone/feed") { const b = await json(); if (!b || !Array.isArray(b.rows)) return send(req, res, 400, { error: "expected { world?, rows: [...] }" }); return send(req, res, 200, fileMegaphoneFeed(db, b)); }
  if (req.method === "POST" && p === "/api/classicrank/refresh") return send(req, res, 200, await refreshWorn(db, { force: url.searchParams.get("force") === "1" }));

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

  let m;

  // Icons: the extension reads the site's icon in the page and sends the bytes once; apps then show it from the hub.
  if (req.method === "POST" && (m = /^\/api\/icons\/(\d+)$/.exec(p))) {
    const body = await json();
    if (!body || !body.data_base64) return send(req, res, 400, { error: "data_base64 required" });
    const buf = Buffer.from(String(body.data_base64), "base64");
    if (buf.length < 50 || buf.length > 200 * 1024) return send(req, res, 400, { error: "icon must be 50 bytes to 200 KB" });
    const ext = imageExt(buf);
    if (!ext) return send(req, res, 400, { error: "not a PNG, GIF or WebP image" });
    const id = Number(m[1]);
    const dir = join(DATA, "icons", "cozy");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${id}.${ext}`), buf);
    upsertItems(db, [{ id, name: null, icon_url: `/data/icons/cozy/${id}.${ext}`, icon_source: body.source_url ?? null }]);
    return send(req, res, 200, { ok: true, icon_url: `/data/icons/cozy/${id}.${ext}` });
  }
  // MSClassic's own icons (meowdb's files of the game): MSClassic recoloured some items (Warrior Potion is purple there, orange in GMS),
  // so a meowdb picture always wins over maplestory.io's. The browser reads them on cdn.meowdb.com (meowdb refuses server downloads)
  // and sends the bytes here; they are kept in data/icons/meowdb/<gameId>.png and every item with that game id uses them.
  if (req.method === "POST" && (m = /^\/api\/icons\/meowdb\/(\d+)$/.exec(p))) {
    const body = await json(); const buf = Buffer.from(String(body?.data_base64 || ""), "base64");
    if (buf.length < 50 || buf.length > 200 * 1024 || !isPng(buf)) return send(req, res, 400, { error: "a PNG of 50 bytes to 200 KB required" });
    const gid = Number(m[1]), dir = join(DATA, "icons", "meowdb"); await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${gid}.png`), buf);
    const n = db.prepare("UPDATE items SET icon_url = ?, icon_source = 'meowdb' WHERE game_id = ? AND (icon_source IS NULL OR icon_source NOT LIKE 'cozy%')").run(`/data/icons/meowdb/${gid}.png`, gid).changes;
    return send(req, res, 200, { ok: true, items: n, icon_url: `/data/icons/meowdb/${gid}.png` });
  }
  // Several meowdb icons in one request: { icons: [{ id, data_base64 }] (max 40, each a PNG of 50 bytes to 64 KB), miss?: [ids meowdb has no icon for] }.
  // Each icon is checked on its own; the answer lists what was kept and what was refused, so one bad file does not lose the batch.
  if (req.method === "POST" && p === "/api/icons/meowdb-bulk") {
    const b = await json(); if (!b || !Array.isArray(b.icons)) return send(req, res, 400, { error: "expected { icons: [{ id, data_base64 }] }" });
    const dir = join(DATA, "icons", "meowdb"); await mkdir(dir, { recursive: true });
    const upd = db.prepare("UPDATE items SET icon_url = ?, icon_source = 'meowdb' WHERE game_id = ? AND (icon_source IS NULL OR icon_source NOT LIKE 'cozy%')");
    const saved = [], refused = []; let items = 0;
    for (const ic of b.icons.slice(0, 40)) {
      const gid = Number(ic?.id), buf = Buffer.from(String(ic?.data_base64 || ""), "base64");
      if (!(Number.isInteger(gid) && gid > 0 && gid < 1e9)) { refused.push({ id: ic?.id ?? null, why: "bad id" }); continue; }
      if (buf.length < 50 || buf.length > BULK_ICON_MAX) { refused.push({ id: gid, why: "size" }); continue; }
      if (!isPng(buf)) { refused.push({ id: gid, why: "not a PNG" }); continue; }
      await writeFile(join(dir, `${gid}.png`), buf);
      items += upd.run(`/data/icons/meowdb/${gid}.png`, gid).changes; saved.push(gid);
    }
    let missing = null;
    if (Array.isArray(b.miss) && b.miss.length) missing = await addMeowdbMissing(DATA, b.miss.slice(0, 200));
    return send(req, res, 200, { ok: true, saved: saved.length, items, refused, missing });
  }
  // Skill icons (meowdb.com/msclassic/classes/icons/<id>.png) saved by the extension into data/icons/skills/<id>.png
  if (req.method === "GET" && p === "/api/icons/skills-needed") {
    const { readdir, readFile: rfS } = await import("node:fs/promises");
    const have = new Set((await readdir(new URL("./data/icons/skills/", import.meta.url)).catch(() => [])).map((f) => f.replace(/\.png$/, "")));
    let cat = { skills: [] }; try { cat = JSON.parse(await rfS(new URL("./data/reference/skills-catalog.json", import.meta.url), "utf8")); } catch { /* none */ }
    const { releasedSkills: rel } = await import("./lib/released.mjs"); const list = []; for (const sk of await rel((await import("node:url")).fileURLToPath(new URL("./data/", import.meta.url)), cat.skills || [])) { const m = String(sk.icon_url || "").match(/\/icons\/(\d+)\.png/); if (m && !have.has(m[1])) list.push({ id: m[1], url: sk.icon_url }); }
    return send(req, res, 200, { items: list, saved: have.size });
  }
  { const m = req.method === "POST" && p.match(/^\/api\/icons\/skill\/(\d+)$/);
    if (m) { const { writeFile: wfS, mkdir: mkS } = await import("node:fs/promises"); const b = await json(); const buf = Buffer.from(String(b?.data_base64 || ""), "base64");
      if (!isPng(buf)) return send(req, res, 400, { error: "not a PNG" });
      const dir = new URL("./data/icons/skills/", import.meta.url); await mkS(dir, { recursive: true }); await wfS(new URL(m[1] + ".png", dir), buf); return send(req, res, 200, { ok: true }); } }



  // Settings that follow you across apps. Only a fixed list of keys is accepted.
  // Every app's saved state, in one place (shared/js/central-store.mjs keeps each app's localStorage keys in step with this)
  if (p === "/api/appstate") {
    const dir = join(suiteRoot("MSClassicSuite"), "hub-user", "appstate");
    const file = (app) => join(dir, String(app || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40) + ".json");
    const readState = (app) => readVersioned(file(app), { schema: 1, fallback: {} });   // version 0 (a flat object) reads as version 1 unchanged
    if (req.method === "GET") { const app = url.searchParams.get("app"); if (!app) return send(req, res, 400, { error: "app required" }); return send(req, res, 200, { app, state: readState(app) }); }
    if (req.method === "POST") {
      const b = await json(); if (!b?.app || typeof b.key !== "string") return send(req, res, 400, { error: "expected { app, key, value }" });
      if (b.value != null && String(b.value).length > 5e6) return send(req, res, 413, { error: "value too large" });   // never cut: a cut value is broken JSON
      // one write at a time per app, so two keys saved at once cannot overwrite each other
      const f = file(b.app), prev = STATE_LOCKS.get(f) || Promise.resolve();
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




  // The extension's learned pace per site (lib/pace.mjs). GET gives it; POST { host, kind, status } reports one answer and gives
  // the new pace back. Kept in memory and saved to data/pace.json, so what it learned stays.
  if (p === "/api/pace") {
    const host = String((req.method === "GET" ? url.searchParams.get("host") : null) || "").slice(0, 80);
    if (req.method === "GET") { const all = await paces(); return send(req, res, 200, host ? { host, pace: freshPace(all[host], Date.now(), 3, host) } : all); }
    if (req.method === "POST") {
      const b = await json(); if (!b || typeof b.host !== "string" || !["ok", "limit", "error"].includes(b.kind)) return send(req, res, 400, { error: "host and kind (ok, limit, error) required" });
      const all = await paces(), h = b.host.slice(0, 80);
      all[h] = nextPace(freshPace(all[h], Date.now(), 3, h), b.kind, b.status ?? null, Date.now(), Math.min(864e5, Number(b.wait_ms) || 0), { parallel: b.parallel, ms: b.ms }); savePaces();
      if (b.kind === "ok") { try { markCleared(db, h); } catch (e) { console.warn("[rate-limits]", e.message); } }
      return send(req, res, 200, { host: h, pace: all[h] });
    }
  }
  // Per-source poll state: GET ?source= says when the source may be read again (ok_now, next_ok_at) with its validators; POST records one poll result and returns the next interval.
  if (p === "/api/source-state") {
    if (req.method === "GET") { const src = url.searchParams.get("source") || ""; return validSource(src) ? send(req, res, 200, getState(db, src)) : send(req, res, 400, { error: "source required" }); }
    if (req.method === "POST") {
      const b = await json(); if (!b || !validSource(b.source) || !Number.isFinite(Number(b.status))) return send(req, res, 400, { error: "source and status required" });
      return send(req, res, 200, recordPoll(db, { source: b.source, status: Number(b.status), etag: b.etag, last_modified: b.last_modified, changed: b.changed, retry_after_s: Number(b.retry_after_s) || 0 }));
    }
  }
  // Everything the extension logs (every request with its status, time and headers, every step, error and pace change), one JSON
  // line each in web-apps/data/logs/extension-YYYY-MM-DD.jsonl, to read when working on it.
  // Sites that told us to slow down (HTTP 429): kept so the apps can show a notice.
  // Ids from other sites, per source (game ids from kerning.gg / msclassicfashion.com ...).

  return null;
}

