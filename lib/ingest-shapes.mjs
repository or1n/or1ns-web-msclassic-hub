// Shape checks for what the Chrome extension POSTs to the hub (the paths its relay allows).
// Only validates: the handler still gets the original body (s.object would drop unknown keys, so the cleaned value is ignored).
// Where the extension may send a field or not, it is optional here: a check must never turn away what it really sends.
import { s, check } from "../../../../shared/node/schema.mjs";

const MB = 1024 * 1024;
/** @param {string} path @param {string} what @returns {{ ok: false, error: string }} */
const no = (path, what) => ({ ok: false, error: `${path || "body"}: ${what}` });
/** @param {any} value @returns {{ ok: true, value: any }} */
const yes = (value) => ({ ok: true, value });

/** A plain object (not a list, not null). */
/** @returns {import("../../../../shared/node/schema.mjs").Rule} */
const obj = () => (v, p) => (v && typeof v === "object" && !Array.isArray(v) ? yes(v) : no(p, "must be an object"));
/** A list of plain objects. */
const objects = (max, min = 0) => s.array(obj(), { min, max });
/** Text that is kept as it is (page HTML and such): no trimming, large limit. */
const text = (max = 16 * MB) => s.string({ max, trim: false });
const short = (max = 2000) => s.string({ max, trim: false });
const id = () => s.int({ min: 1, max: Number.MAX_SAFE_INTEGER });
const opt = s.optional;
/** Text or a number (ids that the hub reads with String() or Number()). */
/** @returns {import("../../../../shared/node/schema.mjs").Rule} */
const textOrNumber = (max = 200) => (v, p) => (typeof v === "number" ? s.number()(v, p) : s.string({ max, trim: false })(v, p));

const SHAPES = {
  "/api/catalog": s.object({ items: objects(20000) }),
  "/api/ingest": s.object({ format: s.string({ max: 60 }), items: objects(20000), source: opt(short(200)), captured_at: opt(short(100)) }),
  "/api/item-detail": s.object({ id: id(), name: opt(short(500)), game_id: opt(textOrNumber()), captured_at: opt(short(100)), base_stats: opt(obj()), stat_ranges: opt(obj()) }),
  "/api/item-places": s.object({ rows: objects(50000) }),
  "/api/items/relink": s.object({ from: id(), to: id() }),
  "/api/market-snapshot": s.object({ item_id: id(), stats: obj(), source: opt(short(200)) }),
  "/api/meowdb/api-capture": s.object({ url: short(4000), page: opt(short(4000)), json: s.any(), name: opt(short(500)), world: opt(short(200)) }),
  "/api/meowdb/card": s.object({ html: text(), url: opt(short(4000)) }),
  "/api/mesowatch/item": s.object({ id: textOrNumber(), rows: opt(objects(50000)), history: opt(objects(100000)) }),
  "/api/mesowatch/recent": s.object({ world: opt(s.string({ max: 40 })), rows: objects(5000, 1) }),
  "/api/mesowatch/list": s.object({ world: opt(s.string({ max: 40 })), rows: objects(5000, 1) }),
  "/api/megaphone/feed": s.object({ world: opt(s.string({ max: 40 })), rows: objects(300, 1) }),
  "/api/mesowatch/sold": s.object({ id: textOrNumber(), rows: objects(50000) }),
  "/api/nexon/post": s.object({ kind: s.string({ oneOf: ["news", "general-post"] }), id: id(), name: s.string({ min: 1, max: 300 }), category: s.string({ min: 1, max: 40 }), live_date: s.string({ min: 10, max: 40 }), summary: opt(short(1000)), body: s.string({ min: 1, max: 600000, trim: false }) }),
  "/api/price-points": s.object({ source: s.string({ min: 1, max: 200 }), points: objects(50000), captured_at: opt(short(100)), job_id: s.any(), context: opt(obj()) }),
  "/api/rate-limits": s.object({ host: s.string({ min: 1, max: 300 }), path: opt(short(5000)), wait_ms: opt(s.number({ min: 0, max: 1e10 })), at: opt(short(100)) }),
  "/api/item-stats": s.object({ items: s.array(obj(), { max: 2000 }) }),
  "/api/prefs": s.object({ key: s.string({ min: 1, max: 40 }), value: s.any() }),   // the value size is capped in the route (PREF_VALUE_MAX)
  "/api/jobs": s.object({ kind: s.string({ min: 1, max: 60 }), params: s.any(), return_url: opt(short(4000)), created_by: opt(short(200)) }),
  "/api/hub/gaps": s.object({ top: opt(short(80)), sub: opt(short(120)), ids: opt(s.array(s.any(), { max: 20000 })), names: opt(s.array(s.any(), { max: 20000 })), no_price: opt(s.array(s.any(), { max: 20000 })) }),
  "/api/icons/meowdb-bulk": s.object({ icons: s.array(obj(), { max: 40 }), miss: opt(s.array(s.any(), { max: 200 })) }),   // each icon { id, data_base64 }: PNG and size are checked in the route
  "/api/sales": s.object({ item_id: id(), rows: objects(50000) }),
  "/api/crate-queue": obj(),
  "/api/jobs/next": obj(), "/api/jobs/missing-detail": obj(),   // the routes check their own fields
  "/api/listing-flags": s.object({ item_id: id(), sig: s.string({ min: 1, max: 200, trim: false }), price: opt(s.number({ min: 0, max: 1e13 })), reason: opt(short(40)), restore: opt(s.any()), detail: opt(s.any()) }),
  "/api/ext-log": s.object({ lines: objects(100000, 1) }),
  "/api/pace": s.object({ host: s.string({ min: 1, max: 300 }), kind: s.string({ oneOf: ["ok", "limit", "error"] }), status: s.any(), wait_ms: opt(s.number({ min: 0, max: 1e10 })), parallel: opt(s.number({ min: 0, max: 100 })), ms: opt(s.number({ min: 0, max: 1e7 })) }),
  "/api/classicrank/page": s.object({ url: s.string({ min: 1, max: 8000 }), html: s.string({ min: 1, max: 16 * MB, trim: false }) }),
  "/api/external-ids": s.object({ source: s.string({ min: 3, max: 40, pattern: /^[a-z0-9.-]{3,40}$/ }), rows: s.array(s.any(), { max: 200000 }) }),
  "/api/meso-prices": s.object({ per_1k: s.number({ min: 0, max: 1e12 }), currency: s.string({ pattern: /^[A-Z]{3}$/ }), source: opt(short(200)), server: opt(short(200)), sort: opt(short(200)), url: opt(short(8000)), captured_at: opt(short(100)) }),
  "/api/source-state": s.object({ source: s.string({ min: 2, max: 80, pattern: /^[a-z0-9][a-z0-9._:-]{1,79}$/ }), status: s.number({ min: 0, max: 999 }), etag: opt(short(200)), last_modified: opt(short(100)), changed: opt(s.any()), retry_after_s: opt(s.number({ min: 0, max: 1e6 })) }),
  "/api/megaphone": s.object({ text: s.string({ min: 1, max: 2 * MB, trim: false }), url: opt(short(8000)) }),
};

// /api/icons/<digits> and /api/jobs/<id>
const ICON = s.object({ data_base64: s.string({ min: 1, max: 2 * MB, trim: false }), source_url: opt(short(4000)) });
const JOB = s.object({ status: opt(s.string({ max: 40 })), progress: s.any(), result: s.any(), done: s.any(), total: s.any(), checkpoint: s.any() });

/** @param {string} path @returns {import("../../../../shared/node/schema.mjs").Rule | null} */
function ruleFor(path) {
  if (Object.hasOwn(SHAPES, path)) return SHAPES[path];
  if (/^\/api\/icons\/\d+$/.test(path)) return ICON;
  if (/^\/api\/jobs\/[\w-]+$/.test(path)) return JOB;
  return null;
}

// How much of a body is read before the shape check: the same limit as the route's own entry (a test compares them).
const KB = 1024;
const LIMITS = {
  "/api/catalog": 16 * MB, "/api/ingest": 16 * MB, "/api/item-detail": 256 * KB, "/api/item-places": MB, "/api/items/relink": 4 * KB, "/api/market-snapshot": 64 * KB,
  "/api/meowdb/api-capture": 16 * MB, "/api/meowdb/card": 8 * MB, "/api/mesowatch/item": 16 * MB, "/api/mesowatch/recent": 4 * MB, "/api/mesowatch/list": 16 * MB,
  "/api/megaphone/feed": MB, "/api/mesowatch/sold": 16 * MB, "/api/nexon/post": 4 * MB, "/api/price-points": 16 * MB, "/api/rate-limits": 4 * KB, "/api/item-stats": 4 * MB,
  "/api/prefs": 2 * MB, "/api/jobs": 512 * KB, "/api/hub/gaps": MB, "/api/icons/meowdb-bulk": 4 * MB, "/api/sales": 16 * MB, "/api/crate-queue": 64 * KB,
  "/api/jobs/next": 64 * KB, "/api/jobs/missing-detail": 512 * KB, "/api/listing-flags": 256 * KB, "/api/ext-log": 4 * MB, "/api/pace": 4 * KB,
  "/api/classicrank/page": 16 * MB, "/api/external-ids": 16 * MB, "/api/meso-prices": 4 * KB, "/api/source-state": 4 * KB, "/api/megaphone": 4 * MB,
};
/** @param {string} path a path that has a shape check */
export const bodyLimit = (path) => LIMITS[path] ?? (/^\/api\/icons\/\d+$/.test(path) ? MB : 2 * MB);

/** True when this POST path has a shape check here. */
export const hasShape = (path) => ruleFor(path) !== null;

/** Checks a parsed body for a path. The body is not changed. @returns {{ ok: true } | { ok: false, error: string }} */
export function checkBody(path, body) {
  const rule = ruleFor(path);
  if (!rule) return { ok: true };
  const r = check(rule, body);
  return r.ok === true ? { ok: true } : { ok: false, error: /** @type {any} */ (r).error };
}
