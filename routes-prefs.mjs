// Settings documents per app and profile: GET/PUT /api/prefs/doc/:app?profile=default (lib/prefs-doc.mjs). Same origin only (the write guard runs first).
// The first GET of an app without a document imports what the older mirror (shared/js/central-store.mjs) kept, once (lib/prefs-migrate.mjs).
import { statSync } from "node:fs";
import { join } from "node:path";
import { createPrefDocs, DOC_APPS, DOC_MAX, cleanProfile } from "./lib/prefs-doc.mjs";
import { DOC_SOURCES, docFromAppstate } from "./lib/prefs-migrate.mjs";
import { readVersioned } from "../../../shared/node/versioned-json.mjs";
import { suiteRoot } from "../../../shared/node/userdir.mjs";

const docs = createPrefDocs();
const ROUTE = /^\/api\/prefs\/doc\/([a-z0-9-]{1,40})$/;

/** The older mirror of an app's settings: { state, at } or null. */
function mirrored(app) {
  const src = DOC_SOURCES[app]; if (!src) return null;
  const file = join(suiteRoot("MSClassicSuite"), "hub-user", "appstate", src.file + ".json");
  try { return { state: readVersioned(file, { schema: 1, fallback: {} }), at: statSync(file).mtime.toISOString() }; } catch { return null; }
}

export async function routePrefs(req, res, p, url, { send, readBody, store = docs, legacy = mirrored }) {
  const m = ROUTE.exec(p);
  if (!m) return null;
  const app = m[1], profile = cleanProfile(url.searchParams.get("profile"));
  if (!DOC_APPS.has(app)) return send(req, res, 404, { error: "unknown app" });
  if (!profile) return send(req, res, 400, { error: "bad profile" });
  if (req.method === "GET") {
    let d = store.read(profile, app);
    if (!d.doc && profile === "default") {   // first time: import the mirrored settings once, stamped with the mirror file's own time
      const mir = legacy(app), doc = mir && docFromAppstate(app, mir.state);
      if (doc && store.write(profile, app, { doc, updated_at: mir.at }).status === 200) d = store.read(profile, app);
    }
    return send(req, res, 200, { app, profile, v: d.v, updated_at: d.updated_at, doc: d.doc });   // sendFast adds the ETag and answers 304 to If-None-Match
  }
  if (req.method === "PUT") {
    let b; try { b = JSON.parse(await readBody(req, DOC_MAX + 4096)); } catch (e) { return send(req, res, /** @type {any} */ (e)?.status === 413 ? 413 : 400, { error: /** @type {any} */ (e)?.status === 413 ? "document too large" : "bad JSON" }); }
    const want = req.headers["if-match"];
    if (want && want !== store.read(profile, app).etag) return send(req, res, 412, { error: "the stored document changed", stored: (({ v, updated_at, doc }) => ({ v, updated_at, doc }))(store.read(profile, app)) });
    const r = store.write(profile, app, b || {});
    return send(req, res, r.status, r.body);
  }
  return send(req, res, 405, { error: "GET or PUT" });
}
