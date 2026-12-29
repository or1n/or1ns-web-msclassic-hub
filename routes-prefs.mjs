// Settings documents per app and profile: GET/PUT /api/prefs/doc/:app?profile=default (lib/prefs-doc.mjs). Same origin only (the write guard runs first).
// The first GET of an app without a document imports what the older mirror (shared/js/central-store.mjs) kept, once (lib/prefs-migrate.mjs).
import { statSync } from "node:fs";
import { join } from "node:path";
import { createPrefDocs, DOC_APPS, DOC_MAX, cleanProfile } from "./lib/prefs-doc.mjs";
import { DOC_SOURCES, docFromAppstate } from "./lib/prefs-migrate.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { noBody } from "./lib/legacy-body.mjs";
import { readVersioned } from "../../../shared/node/versioned-json.mjs";
import { suiteRoot } from "../../../shared/node/userdir.mjs";

const docs = createPrefDocs();
const ROUTE = /^\/api\/prefs\/doc\/([a-z0-9-]{1,40})$/;
const PATH = "/api/prefs/doc/:app([a-z0-9-]{1,40})";

/** The older mirror of an app's settings: { state, at } or null. */
function mirrored(app) {
  const src = DOC_SOURCES[app]; if (!src) return null;
  const file = join(suiteRoot("MSClassicSuite"), "hub-user", "appstate", src.file + ".json");
  try { return { state: readVersioned(file, { schema: 1, fallback: {} }), at: statSync(file).mtime.toISOString() }; } catch { return null; }
}

/** The app and profile of a request, or null after the refusal was sent. */
function target(req, res, c) {
  const app = c.params.app, profile = cleanProfile(c.url.searchParams.get("profile"));
  if (!DOC_APPS.has(app)) return c.send(req, res, 404, { error: "unknown app" }), null;
  if (!profile) return c.send(req, res, 400, { error: "bad profile" }), null;
  return { app, profile };
}

export const prefsRoutes = createRouteTable()
  .add({ method: "GET", path: PATH, summary: "One app's settings document (?profile=).", handler: (req, res, c) => {
    const t = target(req, res, c); if (!t) return;
    const { app, profile } = t, { store, legacy } = c;
    let d = store.read(profile, app);
    if (!d.doc && profile === "default") {   // first time: import the mirrored settings once, stamped with the mirror file's own time
      const mir = legacy(app), doc = mir && docFromAppstate(app, mir.state);
      if (doc && store.write(profile, app, { doc, updated_at: mir.at }).status === 200) d = store.read(profile, app);
    }
    return c.send(req, res, 200, { app, profile, v: d.v, updated_at: d.updated_at, doc: d.doc });   // sendFast adds the ETag and answers 304 to If-None-Match
  } })
  .add({ method: "PUT", path: PATH, summary: "Save one app's settings document (If-Match answers 412 when it changed).", limit: DOC_MAX + 4096, body: noBody, handler: (req, res, c) => {
    const t = target(req, res, c); if (!t) return;
    const { app, profile } = t, { store } = c;
    const want = req.headers["if-match"];
    if (want && want !== store.read(profile, app).etag) return c.send(req, res, 412, { error: "the stored document changed", stored: (({ v, updated_at, doc }) => ({ v, updated_at, doc }))(store.read(profile, app)) });
    const r = store.write(profile, app, c.body || {});
    return c.send(req, res, r.status, r.body);
  } });

export async function routePrefs(req, res, p, url, { send, readBody, store = docs, legacy = mirrored }) {
  const m = ROUTE.exec(p);
  if (!m) return null;
  if (req.method === "PUT") {   // read here, so an oversized document keeps its own message
    try { req.bodyPromise = Promise.resolve(await readBody(req, DOC_MAX + 4096)); } catch (e) { return send(req, res, /** @type {any} */ (e)?.status === 413 ? 413 : 400, { error: /** @type {any} */ (e)?.status === 413 ? "document too large" : "bad JSON" }); }
  }
  if (await prefsRoutes.dispatch(req, res, p, { send, url, store, legacy })) return true;
  return send(req, res, 405, { error: "GET or PUT" });
}
