// Settings documents per app and profile: GET/PUT /api/prefs/doc/:app?profile=default (lib/prefs-doc.mjs). Same origin only (the write guard runs first).
import { createPrefDocs, DOC_APPS, DOC_MAX, cleanProfile } from "./lib/prefs-doc.mjs";

const docs = createPrefDocs();
const ROUTE = /^\/api\/prefs\/doc\/([a-z0-9-]{1,40})$/;

export async function routePrefs(req, res, p, url, { send, readBody }) {
  const m = ROUTE.exec(p);
  if (!m) return null;
  const app = m[1], profile = cleanProfile(url.searchParams.get("profile"));
  if (!DOC_APPS.has(app)) return send(req, res, 404, { error: "unknown app" });
  if (!profile) return send(req, res, 400, { error: "bad profile" });
  if (req.method === "GET") {
    const d = docs.read(profile, app);
    return send(req, res, 200, { app, profile, v: d.v, updated_at: d.updated_at, doc: d.doc });   // sendFast adds the ETag and answers 304 to If-None-Match
  }
  if (req.method === "PUT") {
    let b; try { b = JSON.parse(await readBody(req, DOC_MAX + 4096)); } catch (e) { return send(req, res, /** @type {any} */ (e)?.status === 413 ? 413 : 400, { error: /** @type {any} */ (e)?.status === 413 ? "document too large" : "bad JSON" }); }
    const want = req.headers["if-match"];
    if (want && want !== docs.read(profile, app).etag) return send(req, res, 412, { error: "the stored document changed", stored: (({ v, updated_at, doc }) => ({ v, updated_at, doc }))(docs.read(profile, app)) });
    const r = docs.write(profile, app, b || {});
    return send(req, res, r.status, r.body);
  }
  return send(req, res, 405, { error: "GET or PUT" });
}
