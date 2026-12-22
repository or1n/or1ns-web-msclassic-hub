// T13 (C2): IDOR tests. In cookie mode (MSC_PROFILE_MODE=cookie) the profile is the browser's own random id (cookie msc_pid), never a name the page sends.
// Profile A must not read or change profile B on any per-person route: map time, training sessions, saved filters, settings documents.
// All data lives in :memory: databases and in-memory stores; nothing touches the live database or the user's prefs file.
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "../lib/db.mjs";
import { trackerRoutes } from "../routes-trackers.mjs";
import { sessionRoutes } from "../../maple-watch/routes-watch-sessions.mjs";
import { filterRoutes } from "../routes-filters.mjs";
import { routePrefs } from "../routes-prefs.mjs";
import { createFilterStore } from "../lib/saved-filters.mjs";
import { createPrefDocs } from "../lib/prefs-doc.mjs";
import { withProfileScope, profileIdOf, profileMode, newProfileId, COOKIE } from "../lib/profile-scope.mjs";
import * as M40 from "../lib/migrations-pending/m40-profile-cookie.mjs";

const A = newProfileId(), B = newProfileId();
const mem = () => { const m = new Map(); return { get: (k) => m.get(k) || null, set: (k, value, updated_at) => m.set(k, { value, updated_at }) }; };
const freshDb = () => { const db = new DatabaseSync(":memory:"); for (const n of ["m22-watch-map-time", "m26-rename-mwatch-map-time", "m28-mwatch-sessions", "m29-mwatch-session-pause"]) { const m = ALL_MIGRATIONS.find((x) => x.name === n); db.exec(m.sql); m.run?.(db); } return db; };

/** One request as a browser holding cookie `id` (or none): the handler runs inside the profile scope exactly as the hub's does. */
function as(id, run) {
  return new Promise((resolve, reject) => {
    const headers = id ? { cookie: `${COOKIE}=${id}` } : {};
    const res = { headersSent: false, setHeader() {} };
    withProfileScope((req, rs) => run(req, rs).then(resolve, reject), { mode: "cookie" })({ headers }, res);
  });
}
const route = (table, db, ctx2 = {}) => (id, method, path, body) => as(id, (_r, rs) => new Promise((resolve) => {
  const u = new URL("http://x" + path), out = {};
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: path, headers: id ? { cookie: `${COOKIE}=${id}` } : {} });
  const send = (_q, _s, status, b) => { out.status = status; out.body = b; resolve(out); };
  table.dispatch(req, rs, u.pathname, { db, DATA: ".", send, url: u, ...ctx2 }).then((h) => { if (!h) resolve({ status: 404 }); });
}));

test("map time: A cannot read B's seconds, and naming B's id in the body or the query changes nothing", async () => {
  const call = route(trackerRoutes, freshDb());
  await call(A, "POST", "/api/watch/map-time", { profile: "main", maps: [{ id: 5, seconds: 30 }] });
  await call(B, "POST", "/api/watch/map-time", { profile: "main", maps: [{ id: 6, seconds: 10 }] });
  assert.deepEqual((await call(A, "GET", "/api/watch/map-time?profile=" + B)).body.maps, [{ id: 5, seconds: 30 }], "?profile=B is ignored");
  await call(A, "POST", "/api/watch/map-time", { profile: B, maps: [{ id: 6, seconds: 500 }] });   // tries to write into B
  assert.deepEqual((await call(B, "GET", "/api/watch/map-time")).body.maps, [{ id: 6, seconds: 10 }], "B is untouched");
});

test("training sessions: A cannot see, stop, pause or tick B's running session", async () => {
  const call = route(sessionRoutes, freshDb());
  assert.equal((await call(B, "POST", "/api/sessions/start", { mapId: 9, mapName: "Ellinia" })).status, 200);
  assert.equal((await call(A, "GET", "/api/sessions?profile=" + B)).body.sessions.length, 0, "A lists nothing of B");
  assert.equal((await call(A, "POST", "/api/sessions/stop", { profile: B })).body.session ?? null, null, "A's stop finds no running session");
  await call(A, "POST", "/api/sessions/pause", { profile: B }); await call(A, "POST", "/api/sessions/tick", { profile: B, exp: 99 });
  const b = (await call(B, "GET", "/api/sessions")).body.sessions;
  assert.equal(b.length, 1); assert.equal(b[0].paused, false, "B was not paused by A"); assert.ok(!b[0].ended_at && !b[0].endedAt, "B's session still runs"); assert.equal(b[0].exp ?? 0, 0, "B got no EXP from A");
});

test("saved filters: A cannot read or replace B's list", async () => {
  const store = createFilterStore(mem()), call = route(filterRoutes, null, { store });
  const f = { name: "mine", filter: { join: "all", rules: [{ stat: "watk", op: ">=", value: 10 }] } };
  assert.equal((await call(B, "PUT", "/api/saved-filters", { saved: [f] })).status, 200);
  assert.equal((await call(A, "GET", "/api/saved-filters?profile=" + B)).body.saved.length, 0);
  await call(A, "PUT", "/api/saved-filters", { profile: B, saved: [] });   // tries to wipe B's list
  assert.equal((await call(B, "GET", "/api/saved-filters")).body.saved.length, 1, "B's list survived");
});

test("settings documents: A cannot read or overwrite B's document", async () => {
  const store = createPrefDocs(mem());
  const doc = (id, method, q, body) => as(id, (req0) => new Promise((resolve) => {
    const raw = body === undefined ? "" : JSON.stringify(body), path = "/api/prefs/doc/market";
    const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, headers: { cookie: `${COOKIE}=${id}` } });
    const readBody = async (r) => { let s = ""; for await (const c of r) s += c; return s; };
    routePrefs(req, {}, path, new URL("http://x" + path + q), { send: (_a, _b, status, b) => { resolve({ status, body: b }); return true; }, readBody, store, legacy: () => null }).then((h) => { if (h === null) resolve({ status: 404 }); });
  }));
  assert.equal((await doc(B, "PUT", "", { doc: { secret: 1 }, updated_at: "2026-01-01T00:00:00Z" })).status, 200);
  assert.equal((await doc(A, "GET", "?profile=" + B)).body.doc, null, "A reads its own (empty) document");
  await doc(A, "PUT", "?profile=" + B, { doc: { hacked: 1 }, updated_at: "2026-02-01T00:00:00Z" });
  assert.deepEqual((await doc(B, "GET", "")).body.doc, { secret: 1 }, "B's document is unchanged");
});

test("the scope: a cookie that is not 32 hex is no id; a new browser gets a fresh random id and a HttpOnly cookie", async () => {
  assert.equal(profileIdOf({ headers: { cookie: `${COOKIE}=../../x` } }), "");
  assert.equal(profileIdOf({ headers: { cookie: `${COOKIE}=${A}` } }), A);
  let set = "", seen = "";
  await new Promise((r) => withProfileScope(async (req, res) => { seen = (await import("../lib/profile-scope.mjs")).scopedProfile(); r(); }, { mode: "cookie" })({ headers: {} }, { headersSent: false, setHeader: (_k, v) => { set = v; } }));
  assert.match(seen, /^[a-f0-9]{32}$/); assert.match(set, new RegExp(`^${COOKIE}=${seen}; .*HttpOnly.*SameSite=Lax`));
  assert.notEqual(newProfileId(), newProfileId());
});

test("off by default: named mode wraps nothing and the page still names its profile", async () => {
  assert.equal(profileMode({}), "named"); assert.equal(profileMode({ MSC_PROFILE_MODE: "cookie" }), "cookie"); assert.equal(profileMode({ MSC_PROFILE_MODE: "coookie" }), "cookie", "a typo never opens the looser mode");
  const h = () => {}; assert.equal(withProfileScope(h, { mode: "named" }), h);
  // named mode behaviour (the page names "main") is covered by routes-trackers.test.mjs, which passes unchanged
});

test("the migration (not run live): re-keys default to the owner's id on a copy, refuses a bad id, a non-empty target, and is idempotent", () => {
  const db = freshDb();
  db.prepare("INSERT INTO mwatch_map_time (profile, map_id, day, seconds) VALUES ('default', 1, '2026-12-01', 60)").run();
  db.prepare("INSERT INTO mwatch_sessions (profile, map_id, map_name, started_at, base_at) VALUES ('default', 1, 'x', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')").run();
  assert.deepEqual(M40.plan(db), [{ table: "mwatch_sessions", rows: 1 }, { table: "mwatch_map_time", rows: 1 }]);
  assert.throws(() => M40.run(db, { to: "default" }), /32 hex/);
  let backedUp = ""; const r = M40.run(db, { to: A, backup: (n) => { backedUp = n; } });
  assert.equal(backedUp, M40.NAME); assert.deepEqual(r.moved, { mwatch_sessions: 1, mwatch_map_time: 1 });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM mwatch_map_time WHERE profile = ?").get(A).n, 1);
  assert.equal(M40.run(db, { to: A }).moved.mwatch_map_time, 0, "a second run moves nothing");
  const db2 = freshDb(); db2.prepare("INSERT INTO mwatch_map_time (profile, map_id, day, seconds) VALUES (?, 1, '2026-12-01', 5)").run(B); db2.prepare("INSERT INTO mwatch_map_time (profile, map_id, day, seconds) VALUES ('default', 2, '2026-12-01', 5)").run();
  assert.throws(() => M40.run(db2, { to: B }), /already holds rows/);
  const p = M40.rekeyPrefs({ "doc.default.market": { v: 1 }, "filters.default": { v: 1 }, "doc.default.sin-builder": { v: 2 }, theme: "dark" }, A);
  assert.equal(p.moved, 3); assert.ok(`doc.${A}.market` in p.prefs && `filters.${A}` in p.prefs && !("doc.default.market" in p.prefs) && p.prefs.theme === "dark");
});
