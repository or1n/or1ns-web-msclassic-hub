import { BODY } from "./lib/body-shapes.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { fileMesoWatchSold } from "./lib/ingest-mesowatch.mjs";
import { fileMesoWatchList, fileMesoWatchRecent, putLiveListings } from "./lib/mesowatch-market.mjs";
import { itemByMeowdbId, fileApiAnswer } from "./lib/meowdb-market.mjs";
import { normalize as normalizeLayout, arrange as arrangeLayout } from "./formulas/vitals-layout.mjs";
import { normalizeOverlay, mergeOverlay } from "./formulas/overlay-config.mjs";
import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseItemCard } from "./lib/item-card.mjs";
import { evaluateRules } from "./lib/rules.mjs";
import { readCatalog } from "./routes-catalog.mjs";
import { upsertItemStats } from "./lib/db.mjs";
import { skillBuild } from "./lib/skill-build.mjs";
import { canonicalKey, createLimiter } from "./formulas/key-send-policy.mjs";
import { findItem, addAlias, ensureAliases, rebuildAliases } from "./lib/aliases.mjs";
import { releasedSkills } from "./lib/released.mjs";
import { buffCatalog } from "./lib/buff-catalog.mjs";
import { isPng } from "./routes-market-lib.mjs";
import { json, writeJson, loadScans, NAME_ALIAS, applyCard, STATIC_GET, jsonObj, SKILL_LIMIT } from "./routes-data-lib.mjs";
import { dataGetRoutes } from "./routes-data-ref.mjs";
export * from "./routes-data-lib.mjs";
export { dataGetRoutes };

// latest buff alert for the overlay window (in memory: it only matters for the next few seconds)
let overlayAlert = null, overlayAlertSeq = 0;
// Maple Watch start key (in memory): which key is armed, and the latest press MWatch saw
let buffArm = { key: "", armed: false }, buffPress = { id: 0, at: 0 };
let buffState = { at: 0, seq: 0 }, buffCmd = { id: 0, cmd: "", i: null, at: 0 };
const safeSession = (s) => String(s || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
const safeFile = (s) => String(s || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 80);
const buffClients = new Set();
const keyLimiter = createLimiter({ perRuleMs: 1000, perMinute: 20 });
let keySendSeq = 0;
let lastSavedList = "";
let vitalsState = { at: 0, sharing: false, hp: null, mp: null, exp: null, stats: {} };
const stateOut = () => ({ ...buffState, age: buffState.at ? Date.now() - buffState.at : null, arm: buffArm, press: buffPress });
export function broadcast(who, event, data) {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of buffClients) if (c.who === who) { try { c.res.write(line); } catch { buffClients.delete(c); } }
}

/** Reference and design routes on the route table (size limit, body check and the generated API docs come with it). */
export const dataRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/rules", summary: "The saved alert rules.", handler: async (req, res, c) => c.send(req, res, 200, await json(join(c.DATA, "rules", "rules.json"), { rules: [] })) })
  .add({ method: "POST", path: "/api/rules", summary: "Save the alert rules: { rules: [...] }.", limit: SKILL_LIMIT, body: (/** @type {any} */ v) => (v && Array.isArray(v.rules) ? { ok: true, value: v } : { ok: false, error: "expected { rules: [...] }" }), handler: async (req, res, c) => { const rules = /** @type {any} */ (c.body).rules; await writeJson(join(c.DATA, "rules", "rules.json"), { rules }); c.send(req, res, 200, { ok: true, count: rules.length }); } })
  .add({ method: "GET", path: "/api/skills", summary: "The full skill catalog of the Classic world (3rd and 4th job are parked until the game has them).", handler: async (req, res, c) => {
    const j = await json(join(c.DATA, "reference", "skills-catalog.json"), { updated_at: null, skills: [] });
    const skills = await releasedSkills(c.DATA, j.skills);
    c.send(req, res, 200, { ...j, count: skills.length, skills });
  } })
  .add({ method: "GET", path: "/api/buffs/catalog", summary: "Every timed buff (skill id, name, job, durations, picture) and the frame and shade pictures Maple Watch and MWatch recognise from.", handler: async (req, res, c) => c.send(req, res, 200, await buffCatalog(c.DATA)) })
  .add({ method: "GET", path: "/api/skill-build", summary: "One character's skills: ?job= and ?level= give the job line, SP per job, max levels and buff lengths.", handler: async (req, res, c) => { const q = new URL(req.url, "http://x").searchParams; c.send(req, res, 200, await skillBuild(c.DATA, { job: q.get("job"), level: q.get("level") })); } })
  .add({ method: "GET", path: "/api/overlay", summary: "The one overlay config: { design (shared by buff and HP/MP alerts), parts, parseFps 1 to 10, legacy? }. Old files with hpmpDesign are read as the one design.", handler: async (req, res, c) => c.send(req, res, 200, normalizeOverlay(await json(join(c.DATA, "overlay.json"), null))) })
  .add({ method: "POST", path: "/api/overlay", summary: "Save the overlay config: any of { design, parts: { buffs: { on } }, parseFps (1 to 10) }; the old { hpmpDesign } post is read as design. MWatch uses it at once.", limit: 256 * 1024, body: (/** @type {any} */ v) => (v && typeof v === "object" && ((v.design && typeof v.design === "object") || (v.hpmpDesign && typeof v.hpmpDesign === "object") || (v.parts && typeof v.parts === "object") || "parseFps" in v) ? { ok: true, value: v } : { ok: false, error: "design, parts or parseFps required" }), handler: async (req, res, c) => {
    const body = /** @type {any} */ (c.body), next = mergeOverlay(await json(join(c.DATA, "overlay.json"), null), body);
    await writeFile(join(c.DATA, "overlay.json"), JSON.stringify(next, null, 1));
    if (body.design || body.hpmpDesign) broadcast("app", "design", next.design);
    broadcast("app", "overlayconfig", { parts: next.parts, parseFps: next.parseFps });
    c.send(req, res, 200, { ok: true, parseFps: next.parseFps, parts: next.parts });
  } })
  .add({ method: "POST", path: "/api/skills", summary: "File the skill catalog from meowdb: { skills: [...] } (up to 2000).", limit: SKILL_LIMIT, body: (/** @type {any} */ v) => (v && Array.isArray(v.skills) && v.skills.length ? { ok: true, value: v } : { ok: false, error: "skills (a list) required" }), handler: async (req, res, c) => {
    const body = /** @type {any} */ (c.body);
    const skills = body.skills.slice(0, 2000).map((x) => ({ name: String(x.name || "").slice(0, 80), job: String(x.job || "").slice(0, 40), rank: String(x.rank || "").slice(0, 20), max_level: Number(x.max_level) || null, cooldown: x.cooldown ? String(x.cooldown).slice(0, 40) : null, duration: x.duration ? String(x.duration).slice(0, 60) : null, description: String(x.description || "").slice(0, 600), prerequisite: x.prerequisite ? String(x.prerequisite).slice(0, 200) : null, icon_url: x.icon_url ? String(x.icon_url).slice(0, 300) : null, source_url: x.source_url ? String(x.source_url).slice(0, 200) : null, source: "meowdb.com" }));
    const out = { updated_at: new Date().toISOString(), source: "https://meowdb.com/msclassic/skills", count: skills.length, skills };
    await mkdir(join(c.DATA, "reference"), { recursive: true });
    await writeFile(join(c.DATA, "reference", "skills-catalog.json"), JSON.stringify(out, null, 1));
    c.send(req, res, 200, { ok: true, count: skills.length });
  } });
/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const dataPostRoutes = createRouteTable()
  .add({ method: "POST", limit: 2 * 1024 * 1024, path: "/api/overlay/live", body: BODY["/api/overlay/live"], summary: "live preview while designing: MWatch draws the design over the game until 'on' is false", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const icon = String(body?.icon ?? "");
      broadcast("app", "live", { on: !!body?.on, design: body?.design ?? null, buff: String(body?.buff ?? "").slice(0, 60), key: String(body?.key ?? "").slice(0, 20), icon: icon.length < 200000 ? icon : "" });
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 64 * 1024, path: "/api/overlay/alert", body: BODY["/api/overlay/alert"], summary: "Buff alerts: the Maple Watch page posts one when a buff is gone; the overlay window polls the latest one.", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const text = String(body?.text ?? "").slice(0, 120), clear = !!body?.clear;
      if (!text && !clear) return send(req, res, 400, { error: "text required" });
      const icon = String(body?.icon ?? "");
      // hold: stays on the game until a clear for the same buff comes
      overlayAlert = { id: ++overlayAlertSeq, text, buff: String(body?.buff ?? "").slice(0, 60), key: String(body?.key ?? "").slice(0, 20), icon: icon.length < 200000 ? icon : "", hold: !!body?.hold, clear, at: Date.now() };
      broadcast("app", "alert", overlayAlert);
      return send(req, res, 200, { ok: true, id: overlayAlert.id });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/nx-teach", body: BODY["/api/nx-teach"], summary: "a recording's own notes (the map-change recorder: brightness and match scores per look) next to its pictures NX reader: an icon you named after it was not recognised (its picture and how the matching ", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const body = c.body; if (!body?.name) return send(req, res, 400, { error: "name required" });
      const dir = join(DATA, "nx-teach"); await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${Date.now()}-${String(body.name).replace(/[^A-Za-z0-9]+/g, "-").slice(0, 60)}.json`), JSON.stringify(body));
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 4096, path: "/api/mwatch/sendkey", body: BODY["/api/mwatch/sendkey"], summary: "Key send request (W3): the page asks, MWatch decides. Off by default in MWatch; this route only checks the key name and the rate.", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const key = canonicalKey(body?.key), rule = String(body?.rule ?? "").slice(0, 40);
      if (!key) return send(req, res, 400, { error: "key not allowed" });
      const ok = keyLimiter.allow(rule, Date.now());
      if (!ok.ok) return send(req, res, 429, { error: ok.reason });
      const apps = [...buffClients].filter((c) => c.who === "app").length;
      if (!apps) return send(req, res, 503, { error: "MWatch is not running" });
      broadcast("app", "sendkey", { id: ++keySendSeq, key, rule, at: Date.now() });
      return send(req, res, 200, { ok: true, id: keySendSeq, key });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/meowdb/api-capture", body: BODY["/api/meowdb/api-capture"], summary: "The JSON behind meowdb's price charts: the daily history (asking prices as 'meowdb', sold prices as 'meowdb-sold') and the market summary are filed straight into the database (daily_prices, meowdb_mar", handler: async (req, res, c) => {
    const { send, db } = c;
      const body = c.body, d = body.json;
      if (!db || !d || typeof d !== "object") return send(req, res, 200, { ok: true, filed: 0, item_found: false });
      if (body.world && !/windia/i.test(String(body.world))) return send(req, res, 200, { ok: true, skipped: "world is not Windia" });
      const nm = String(body.name || "").trim() || (db.prepare("SELECT name FROM external_ids WHERE source = 'meowdb' AND ext_id = ?").get(String(d.itemId)) || {}).name || (db.prepare("SELECT name FROM cards WHERE item_id = ?").get(d.itemId) || {}).name;
      const item = (d.itemId && itemByMeowdbId(db, d.itemId)) || (nm ? findItem(db, nm) : null);   // by id, else by name or any known spelling of it
      if (item && nm) addAlias(db, item.id, nm, "meowdb");
      const r = fileApiAnswer(db, body, item?.id);
      return send(req, res, 200, { ok: true, kind: r.kind, filed: r.filed, item_found: !!item });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/mesowatch/item", body: BODY["/api/mesowatch/item"], summary: "The write routes for crafting, NPC shops, looks, the item index and fashion were removed: nothing posted to them (lib/direct-ingest.mjs files them from the direct readers). One item from meso.watch, r", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      const gid = Number(String(b.id || "").split(":").pop()); const item = gid ? db.prepare("SELECT id FROM items WHERE game_id = ? LIMIT 1").get(gid) : null;
      if (!item) return send(req, res, 200, { ok: true, matched: false });
      const at = new Date().toISOString(); let days = 0, listings = 0;
      if (Array.isArray(b.history)) { const put = db.prepare("INSERT OR REPLACE INTO daily_prices (item_id, day, source, median, low, high, n, captured_at) VALUES (?, ?, 'meso.watch', ?, ?, ?, ?, ?)"); for (const h of b.history) { if (h.date && h.median > 0) { put.run(item.id, String(h.date).slice(0, 10), h.median, h.low ?? null, h.high ?? null, h.sold ?? null, at); days++; } } }
      if (Array.isArray(b.rows) && b.rows.length) { listings = putLiveListings(db, item.id, "meso.watch live", b.rows.filter((x) => x && x.price > 0).map((x) => ({ price: Math.round(x.price), qty: x.qty, channel: x.channel, room: x.room, seller: typeof x.seller === "string" ? x.seller.slice(0, 40) : null, map: typeof x.map === "string" ? x.map.slice(0, 80) : null, seen: typeof x.seen === "string" ? x.seen.slice(0, 40) : null })), at, true); }
      return send(req, res, 200, { ok: true, matched: true, item_id: item.id, days, listings });
  } })
  .add({ method: "POST", limit: 4 * 1024 * 1024, path: "/api/mesowatch/recent", body: BODY["/api/mesowatch/recent"], summary: "The meso.watch recent-listings feed: { rows: [{ id: \"basil:<game id>\", price, qty, seller, map, room, channel, seen }] } (up to 5000), filed as one scan of listings per known item.", handler: async (req, res, c) => c.send(req, res, 200, fileMesoWatchRecent(c.db, c.body)) })
  .add({ method: "POST", limit: 1024, path: "/api/fix-categories", body: BODY["/api/fix-categories"], summary: "Read /api/fix-categories", handler: async (req, res, c) => {
    const { send, db } = c;
      let n = 0; for (const r of db.prepare("SELECT json FROM cards").all()) { try { applyCard(db, JSON.parse(r.json)); n++; } catch { /* skip */ } }
      const { sortUnsorted } = await import("./lib/sort-other.mjs"); const sorted = sortUnsorted(db);
      return send(req, res, 200, { ok: true, cards: n, sorted, uncategorised: db.prepare("SELECT COUNT(*) AS n FROM items WHERE COALESCE(site_sub,'') IN ('','Other')").get().n });
  } })
  .add({ method: "POST", limit: 8 * 1024 * 1024, path: "/api/meowdb/card", body: BODY["/api/meowdb/card"], summary: "Read /api/meowdb/card", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const body = c.body;
      /** @type {any} */
      const card = parseItemCard(body.html, { url: body.url || null, capturedAt: new Date().toISOString() });
      if (!card.item_id) return send(req, res, 400, { error: "could not find the item number on the card" });
      // meowdb asks for permission and credit before its data is used. Stored with that status until you confirm.
      card.permission_status = "unconfirmed: email meowdb.com before use, and credit meowdb";
      await writeJson(join(DATA, "reference", "meowdb", `item-${card.item_id}.json`), card);
      if (db) {
        db.prepare("INSERT OR REPLACE INTO cards (item_id, name, json, source_url, captured_at, permission_status) VALUES (?, ?, ?, ?, ?, ?)")
          .run(card.item_id, card.name, JSON.stringify(card), card.source_url, card.captured_at, card.permission_status);
        // Requirements and stats by name: the same item has a different id on every site.
        const stats = {};
        for (const [k, v] of Object.entries(card.requirements || {})) if (v !== null && v !== undefined) stats[`req_${k}`] = typeof v === "number" ? v : { value: null, raw: String(v) };
        for (const [k, v] of Object.entries(card.stats || {})) stats[k] = { value: v.value, raw: v.raw };
        if (card.category) stats.category_meowdb = { value: null, raw: [card.category, card.subtype].filter(Boolean).join(" / ") };
        { const own = db.prepare("SELECT id FROM items WHERE meowdb_id = ? AND LOWER(name) = LOWER(?)").all(card.item_id, card.name || ""); const pick = own.length === 1 ? own[0].id : (db.prepare("SELECT id FROM items WHERE meowdb_id = ? AND LOWER(name) = LOWER(?) AND LOWER(COALESCE(site_sub, '')) = LOWER(?)").get(card.item_id, card.name || "", card.subtype || "")?.id ?? null); if (card.name) upsertItemStats(db, { name: card.name, source: "meowdb.com", status: card.permission_status, capturedAt: card.captured_at, stats, itemId: pick }); }
        if (card.name) db.prepare("UPDATE items SET meowdb_id = ?, icon_source = COALESCE(icon_source, ?) WHERE LOWER(name) = LOWER(?)").run(card.item_id, card.icon_url, card.name);
        applyCard(db, card);
      }
      return send(req, res, 200, { ok: true, item_id: card.item_id, name: card.name, missing: card.missing });
  } });
/** Routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const dataMoreRoutes = createRouteTable()
  .add({ method: "POST", limit: 4 * 1024 * 1024, path: "/api/mwatch/note", body: BODY["/api/mwatch/note"], summary: "Write /api/mwatch/note", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "mwatch", "recordings");
      const body = c.body; const session = safeSession(body.session);
      if (!session || !body.data) return send(req, res, 400, { error: "session and data required" });
      await mkdir(join(recRoot, session), { recursive: true });
      await writeFile(join(recRoot, session, "log.json"), JSON.stringify(body.data, null, 1));
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 1024 * 1024, path: "/api/mwatch/frame", body: BODY["/api/mwatch/frame"], summary: "Write /api/mwatch/frame", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "mwatch", "recordings");
      const body = c.body;
      const session = safeSession(body.session), file = safeFile(body.file);
      const png = String(body.png || "").replace(/^data:image\/png;base64,/, "");
      if (!session || !file.endsWith(".png") || !png) return send(req, res, 400, { error: "session, file (.png) and png required" });
      const frame = Buffer.from(png, "base64");
      if (!isPng(frame)) return send(req, res, 400, { error: "png is not a PNG (8-byte signature)" });
      await mkdir(join(recRoot, session), { recursive: true });
      await writeFile(join(recRoot, session, file), frame);
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "GET", path: "/api/mwatch/sessions", summary: "Read /api/mwatch/sessions", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "mwatch", "recordings");
      let dirs = []; try { dirs = (await readdir(recRoot, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch {}
      return send(req, res, 200, { sessions: dirs });
  } })
  .add({ method: "GET", path: "/api/mwatch/file", summary: "Read /api/mwatch/file", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "mwatch", "recordings");
      const q = new URL(req.url, "http://x").searchParams, session = safeSession(q.get("session")), file = safeFile(q.get("file"));
      if (!session || !file.endsWith(".png")) return send(req, res, 400, { error: "session and file required" });
      try { const buf = await readFile(join(recRoot, session, file)); res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" }); return res.end(buf); } catch { return send(req, res, 404, { error: "not found" }); }
  } })
  .add({ method: "GET", path: "/api/mwatch/frames", summary: "Read /api/mwatch/frames", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "mwatch", "recordings");
      const session = safeSession(new URL(req.url, "http://x").searchParams.get("session"));
      if (!session) return send(req, res, 400, { error: "session required" });
      let files = []; try { files = (await readdir(join(recRoot, session))).filter((f) => f.endsWith(".png")).sort(); } catch {}
      return send(req, res, 200, { session, files });
  } })
  .add({ method: "POST", limit: 4096, path: "/api/mwatch/open", body: BODY["/api/mwatch/open"], summary: "Write /api/mwatch/open", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "mwatch", "recordings");
      const body = c.body;
      const session = safeSession(body.session), dir = session ? join(recRoot, session) : recRoot;
      await mkdir(dir, { recursive: true });
      const { spawn } = await import("node:child_process");
      spawn("explorer.exe", [dir], { detached: true, stdio: "ignore" }).unref();
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 4096, path: "/api/mwatch/arm", body: BODY["/api/mwatch/arm"], summary: "Start key: the page arms a key; MWatch (which only reads whether that key is down) reports a press; the page picks it up.", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      buffArm = { key: String(body.key || "").slice(0, 20), armed: !!body.armed };
      broadcast("app", "arm", buffArm);
      return send(req, res, 200, { ok: true, ...buffArm });
  } })
  .add({ method: "POST", limit: 1024, path: "/api/mwatch/press", body: BODY["/api/mwatch/press"], summary: "Write /api/mwatch/press", handler: async (req, res, c) => {
    const { send } = c;
      if (buffArm.armed) { buffPress = { id: buffPress.id + 1, at: Date.now() }; broadcast("page", "press", buffPress); }
      return send(req, res, 200, { ok: true, press: buffPress });
  } })
  .add({ method: "POST", limit: 1024 * 1024, path: "/api/mwatch/state", body: BODY["/api/mwatch/state"], summary: "Write /api/mwatch/state", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const body = c.body;
      // two Maple Watch tabs open: the one sharing the game wins; a second tab that is not sharing must not make MWatch flip
      // between "Watching" and "Get started" every second
      if (!body.sharing && buffState.sharing && body.tab && buffState.tab && body.tab !== buffState.tab && Date.now() - buffState.at < 5000) return send(req, res, 200, { ok: true, ignored: true });
      buffState = { ...body, at: Date.now(), seq: buffState.seq + 1 };
      broadcast("app", "state", stateOut());
      // the buff list is kept on disk too, so MWatch shows it after a hub restart, before the page is open again
      const list = JSON.stringify({ preset: body.preset, buffs: (body.buffs || []).map((b) => ({ ...b, cls: "grey", status: "page closed" })) });
      if (list !== lastSavedList) { lastSavedList = list; mkdir(join(DATA, "mwatch"), { recursive: true }).then(() => writeFile(join(DATA, "mwatch", "buffs.json"), list)).catch(() => {}); }
      return send(req, res, 200, { ok: true, seq: buffState.seq });
  } })
  .add({ method: "POST", limit: 4096, path: "/api/mwatch/command", body: BODY["/api/mwatch/command"], summary: "Write /api/mwatch/command", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const cmd = String(body.cmd || "");
      if (!["record", "stop", "cancel", "test"].includes(cmd)) return send(req, res, 400, { error: "unknown cmd" });
      buffCmd = { id: buffCmd.id + 1, cmd, i: Number.isInteger(body.i) ? body.i : null, at: Date.now() };
      broadcast("page", "command", buffCmd);
      return send(req, res, 200, { ok: true, ...buffCmd });
  } })
  .add({ method: "GET", path: "/api/overlay/alert", summary: "Read /api/overlay/alert", handler: async (req, res, c) => {
    const { send } = c;
      return send(req, res, 200, overlayAlert ?? { id: 0, text: "", at: 0 });
  } });
export async function routeData(req, res, p, { DATA, send: sendBase, readBody, db }) {
  // 200 answers of the static reference routes may be reused for 60 s (and shown stale for 5 min while revalidating); errors never
  const send = (rq, rs, status, body, type, pre) => {
    if (status === 200 && rq.method === "GET" && STATIC_GET.has(p)) rs.setHeader("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
    return sendBase(rq, rs, status, body, type, pre);
  };
  const rulesFile = join(DATA, "rules", "rules.json");
  if (await dataRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataGetRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataPostRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataMoreRoutes.dispatch(req, res, p, { send, DATA, db })) return true;
  // ---- Maple Watch recordings: frames as PNG files in data/mwatch/recordings/<session>/, to check and delete by hand ----
  // How the overlays are laid out (shared by the web overlay and MWatch). GET gives the layout, and with ?w=&h= the real rectangles for a window of that size.
  if (p === "/api/vitals/layout") {
    const file = join(DATA, "vitals-layout.json");
    if (req.method === "GET") {
      const L = normalizeLayout(await json(file, {})), w = Math.round(Number(new URL(req.url, "http://x").searchParams.get("w"))), h = Math.round(Number(new URL(req.url, "http://x").searchParams.get("h")));
      return send(req, res, 200, { layout: L, arranged: w >= 200 && h >= 150 && w <= 16000 && h <= 9000 ? arrangeLayout(L, { w, h }) : null });
    }
    if (req.method === "POST") {
      const body = parseJsonSafe(await readBody(req, 20_000)); if (!body || typeof body !== "object") return send(req, res, 400, { error: "a layout object is required" });
      const prev = normalizeLayout(await json(file, {})), L = normalizeLayout({ ...body, rev: prev.rev + 1 });
      await writeJson(file, L); return send(req, res, 200, { ok: true, layout: L });
    }
  }
  // HP, MP and EXP as the Vitals page reads them from the game window: the newest reading and the EXP numbers, kept for an overlay or another app to read.
  if (p === "/api/vitals/state") {
    if (req.method === "GET") return send(req, res, 200, { ...vitalsState, age: vitalsState.at ? Date.now() - vitalsState.at : null });
    if (req.method === "POST") {
      const body = parseJsonSafe(await readBody(req, 20_000)), n = (v, hi = 1e15) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(0, Math.min(hi, Number(v))) : null);
      const bar = (b) => (b && n(b.max) ? { cur: n(b.cur), max: n(b.max), pct: Math.round((Math.min(b.cur, b.max) / b.max) * 1000) / 10 } : null);
      const e = body?.exp, st = body?.stats || {};
      // Every open Maple Watch page posts here. A page that is not sharing must not wipe out the page that is (two tabs made the overlay flicker): its post is ignored while
      // another page shared within the last 5 s. The sharing page's own "stopped" post (same page id) is always taken.
      const page = String(body?.page ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16);
      if (!body?.sharing && vitalsState.sharing && vitalsState.page && vitalsState.page !== page && Date.now() - vitalsState.at < 5000) return send(req, res, 200, { ok: true, ignored: "another page is sharing" });
      vitalsState = { at: Date.now(), page, sharing: !!body?.sharing, hp: bar(body?.hp), mp: bar(body?.mp), exp: e && n(e.cur) != null ? { cur: n(e.cur), pct: n(e.pct, 100) } : null, level: n(body?.level, 300),
        stats: { gained: n(st.gained), lost: n(st.lost), perHour: n(st.perHour), perHourSession: n(st.perHourSession), remaining: n(st.remaining), etaMs: n(st.etaMs, 1e12), levelSize: n(st.levelSize), levelUps: n(st.levelUps, 1e4), elapsedMs: n(st.elapsedMs, 1e12) } };
      broadcast("app", "vitals", { ...vitalsState, age: 0 });   // MWatch draws it at once, no polling
      return send(req, res, 200, { ok: true });
    }
  }
  // A trace of every up / not up / gone flip: the watched-area picture at that moment and what the page thought, so a wrong flip can be looked at afterwards.
  if (req.method === "POST" && p === "/api/mwatch/trace") {
    const body = parseJsonSafe(await readBody(req, 400_000)), dir = join(DATA, "mwatch", "trace"), safe = (v, n) => String(v ?? "").replace(/[^A-Za-z0-9 _.:%~>-]+/g, "").slice(0, n);
    await mkdir(dir, { recursive: true });
    const at = new Date().toISOString().replace(/[:.]/g, "-"), tag = safe(body?.buff, 30).replace(/ /g, "-"), png = String(body?.png || "").replace(/^data:image\/png;base64,/, "");
    const base = `${at}_${tag}_${safe(body?.from, 8)}-${safe(body?.to, 8)}`.replace(/[%:~>]/g, "");
    const shot = png && /^[A-Za-z0-9+/=]+$/.test(png) && png.length < 300_000 ? Buffer.from(png, "base64") : null;
    if (shot && isPng(shot)) await writeFile(join(dir, base + ".png"), shot);
    await writeFile(join(dir, "trace.jsonl"), JSON.stringify({ t: at, buff: safe(body?.buff, 60), from: safe(body?.from, 80), to: safe(body?.to, 80), file: base + ".png", note: safe(body?.note, 200) }) + "\n", { flag: "a" });
    const files = (await readdir(dir)).filter((f) => f.endsWith(".png")).sort(); for (const f of files.slice(0, Math.max(0, files.length - 400))) await rm(join(dir, f)).catch(() => {});
    return send(req, res, 200, { ok: true });
  }
  // The Maple Watch settings that must survive a browser that forgets them: each buff's hotkey, length and links, small fields only (pictures and recordings are not here).
  if (p === "/api/mwatch/prefs") {
    const file = join(DATA, "mwatch", "prefs.json");
    if (req.method === "GET") return send(req, res, 200, await json(file, { presets: [] }));
    if (req.method === "POST") {
      const body = parseJsonSafe(await readBody(req, 100_000)), str = (v, n) => String(v ?? "").slice(0, n), num = (v, hi) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(0, Math.min(hi, Number(v))) : undefined);
      if (!Array.isArray(body?.presets)) return send(req, res, 400, { error: "presets (a list) required" });
      const presets = body.presets.slice(0, 10).map((pr) => ({ name: str(pr?.name, 40), buffs: (Array.isArray(pr?.buffs) ? pr.buffs : []).slice(0, 60).map((b) => ({ name: str(b?.name, 80), hotkey: str(b?.hotkey, 20), off: !!b?.off, duration: num(b?.duration, 86400), countAt: num(b?.countAt, 3600), src: str(b?.src, 10), gameId: num(b?.gameId, 1e9), lvl: num(b?.lvl, 300), durKey: str(b?.durKey, 80) })).filter((b) => b.name) }));
      await writeJson(file, { updated_at: new Date().toISOString(), presets });
      return send(req, res, 200, { ok: true });
    }
  }
  if (req.method === "GET" && p === "/api/mwatch/arm") return send(req, res, 200, { ...buffArm, press: buffPress });
  // Live link between the Maple Watch page and the MWatch window: the page posts its state, MWatch posts commands the page runs.
  // Server-Sent Events: MWatch gets every state change at once ("state"), the page gets every command at once ("command").
  if (req.method === "GET" && p === "/api/mwatch/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 1000\n\n");
    const who = new URL(req.url, "http://x").searchParams.get("for") === "page" ? "page" : "app";
    const client = { res, who };
    buffClients.add(client);
    if (who === "app" && buffState.at) res.write(`event: state\ndata: ${JSON.stringify(stateOut())}\n\n`);
    else if (who === "app") { const saved = await json(join(DATA, "mwatch", "buffs.json"), null); if (saved) res.write(`event: state\ndata: ${JSON.stringify({ ...saved, sharing: false, at: 0, seq: 0, arm: buffArm, press: buffPress })}\n\n`); }
    const ping = setInterval(() => res.write(": ping\n\n"), 15000);
    req.on("close", () => { clearInterval(ping); buffClients.delete(client); });
    return;
  }
  if (req.method === "GET" && p === "/api/mwatch/state") return send(req, res, 200, { ...buffState, age: buffState.at ? Date.now() - buffState.at : null, arm: buffArm, press: buffPress, apps: [...buffClients].filter((c) => c.who === "app").length });
  if (req.method === "GET" && p === "/api/mwatch/command") return send(req, res, 200, buffCmd);
  if (req.method === "GET" && p === "/api/alerts") {
    const rules = await json(rulesFile, { rules: [] });
    const scans = await loadScans(DATA);
    const cat = await readCatalog(DATA);
    return send(req, res, 200, evaluateRules(rules.rules, scans, cat.items));
  }
  const refM = p.match(/^[/]api[/]reference[/]([a-z0-9.-]+)[/]([a-z0-9-]+)$/i);
  if (req.method === "GET" && refM) {
    try { return send(req, res, 200, JSON.parse(await readFile(join(DATA, "reference", refM[1], "pages", refM[2] + ".json"), "utf8"))); } catch { return send(req, res, 404, { error: "no such reference page" }); }
  }
  if (req.method === "GET" && (p === "/api/fashion" || p === "/api/fashion-items")) {
    const j = await json(join(DATA, "reference", p === "/api/fashion" ? "fashion-releases.json" : "fashion-items.json"), null);
    return send(req, res, j ? 200 : 404, j || { error: "no msclassicfashion data yet: open msclassicfashion.com/en/mystery with the extension" });
  }
  // The meowdb pages of one crate's items, for the extension to walk (one crate at a time keeps it small).
  if (req.method === "GET" && p === "/api/crate-queue") {
    const idx = await json(join(DATA, "reference", "crate-index.json"), null);
    if (!idx) return send(req, res, 404, { error: "no crate index yet" });
    // per item: the meowdb id and whether its price history is already filed (Windia, full range)
    const mid = db.prepare("SELECT id, meowdb_id FROM items WHERE LOWER(name) = LOWER(?) AND meowdb_id IS NOT NULL LIMIT 1");
    const has = db.prepare("SELECT COUNT(*) AS n FROM daily_prices WHERE item_id = ? AND source = 'meowdb'");
    const scan = (c) => { const todo = [], done = [], missing = []; for (const it of c.items) { const row = mid.get(NAME_ALIAS[it.name] || it.name); if (!row) { missing.push(it.name); continue; } const url = "https://meowdb.com/msclassic/item-db/" + row.meowdb_id; (has.get(row.id).n ? done : todo).push(url); } return { todo, done, missing }; };
    // after the crates: the rest of the market (scrolls, stars, every kind of equip), so a long price history exists for more than fashion
    const q = (list) => list.map((w) => "'" + w + "'").join(",");
    const WEAPONS = ["Claw", "Dagger", "Bow", "Crossbow", "Polearm", "Spear", "Wand", "Staff", "One-Handed Sword", "One-Handed Axe", "One-Handed Blunt Weapon", "Two-Handed Sword", "Two-Handed Axe", "Two-Handed Blunt Weapon", "Knuckle", "Gun"];
    const ARMOUR = ["Hat", "Top", "Bottom", "Overall", "Shoes", "Gloves", "Cape", "Shield"];
    const GROUPS = [
      ["Market: scrolls", "(site_category = 'Scroll' OR site_sub IN ('Scroll','Return Scroll'))"],
      ["Market: throwing stars and ammo", "site_sub IN ('Throwing Star','Bullet','Arrow')"],
      ["Market: earrings and accessories", "site_sub IN (" + q(["Earring", "Accessory", "Pendant", "Face Accessory", "Eye Decoration", "Belt", "Medal", "Ring"]) + ")"],
      ["Market: weapons", "site_category = 'Equip' AND site_sub IN (" + q(WEAPONS) + ")"],
      ["Market: armour", "site_category = 'Equip' AND site_sub IN (" + q(ARMOUR) + ")"],
      ["Market: potions and use items", "site_category = 'Use' AND site_sub IN (" + q(["Potion", "Buff", "Food", "Stimulator", "Return Scroll", "Box"]) + ")"],
    ];
    const groupRows = GROUPS.map(([name, where]) => ({ name, rows: db.prepare("SELECT id, meowdb_id FROM items WHERE meowdb_id IS NOT NULL AND " + where).all() }));
    const gscan = (g) => { const todo = [], done = []; for (const r of g.rows) { const url = "https://meowdb.com/msclassic/item-db/" + r.meowdb_id; (has.get(r.id).n ? done : todo).push(url); } return { todo, done, missing: [] }; };
    const nC = idx.crates.length;
    const runs = [...idx.crates.map((c, i) => { const s = scan(c); return { i, crate: c.crate, start: c.start, period: c.period ?? null, items: c.items.length, done: s.done.length, todo: s.todo.length, missing: s.missing.length, complete: s.todo.length === 0 && s.missing.length === 0 }; }),
      ...groupRows.map((g, k) => { const s = gscan(g); return { i: nC + k, crate: g.name, start: null, period: null, items: g.rows.length, done: s.done.length, todo: s.todo.length, missing: 0, complete: s.todo.length === 0 }; })];
    const sp = new URL(req.url, "http://x").searchParams, iq = sp.get("i"), i = iq == null ? NaN : Number(iq);
    if (!Number.isInteger(i)) return send(req, res, 200, { crates: runs });
    const isGroup = i >= nC;
    const c = isGroup ? { crate: groupRows[i - nC]?.name, start: null } : idx.crates[i]; if (!c || !c.crate) return send(req, res, 404, { error: "no such crate" });
    const s2 = isGroup ? gscan(groupRows[i - nC]) : scan(c), all = sp.get("all") === "1";
    return send(req, res, 200, { crate: c.crate, start: c.start, urls: all ? [...s2.todo, ...s2.done] : s2.todo, skipped: all ? 0 : s2.done.length, missing: s2.missing });
  }
  // The per-world list the meso.watch page loads (price, spread, trend, sold, asks, history per item), filed as declared fields.
  if (req.method === "POST" && p === "/api/mesowatch/list") { const b = parseJsonSafe(await readBody(req)); return send(req, res, 200, fileMesoWatchList(db, b)); }
  if (req.method === "POST" && p === "/api/mesowatch/sold") { const b = parseJsonSafe(await readBody(req)); return send(req, res, 200, { ok: true, ...fileMesoWatchSold(db, b.id, b.rows) }); }
  if (req.method === "POST" && p === "/api/aliases/rebuild") return send(req, res, 200, { ok: true, ...rebuildAliases(db) });
  if (req.method === "GET" && p === "/api/aliases") { ensureAliases(db); const q = new URL(req.url, "http://x").searchParams.get("q"); return send(req, res, 200, { total: db.prepare("SELECT COUNT(*) AS n FROM item_aliases").get().n, rows: db.prepare("SELECT a.alias, a.source, i.name AS item FROM item_aliases a JOIN items i ON i.id = a.item_id WHERE ? IS NULL OR a.alias LIKE ? OR i.name LIKE ? ORDER BY i.name LIMIT 200").all(q || null, "%" + (q || "") + "%", "%" + (q || "") + "%") }); }
  return null;
}

