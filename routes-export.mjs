// Backup export: GET /api/export (download), GET /api/export/status, POST /api/export/verify. This PC only, same origin only.
import { createReadStream, statSync, existsSync } from "node:fs";
import { pipeline } from "node:stream";
import { join, basename } from "node:path";
import { isHost, clientAddress } from "../../../shared/node/guard.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { keepLegacyBody, noBody } from "./lib/legacy-body.mjs";
import { buildExport, verifyExport, exportStatus, recordVerify, exportDir } from "./lib/export.mjs";

let busy = false;
export const exportRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/export/status", summary: "When the last backup was made and checked (this PC only).", handler: (req, res, c) => c.send(req, res, 200, exportStatus(exportDir(c.DATA))) })
  .add({ method: "POST", path: "/api/export/verify", summary: "Check the last backup file (this PC only).", limit: 1024, body: noBody, handler: async (req, res, c) => {
    const dir = exportDir(c.DATA), st = exportStatus(dir);
    if (!st.last) return c.send(req, res, 404, { error: "no export yet" });
    const r = await verifyExport(join(dir, basename(st.last.file)));
    recordVerify(dir, r);
    return c.send(req, res, 200, { ok: r.ok, checks: r.checks, error: r.error || null, ms: r.ms });
  } })
  .add({ method: "GET", path: "/api/export", summary: "Make a backup and download it (this PC only).", handler: async (req, res, c) => {
    if (busy) return c.send(req, res, 429, { error: "an export is already running" });
    busy = true;
    let made;
    try { made = await buildExport(c.db, exportDir(c.DATA), { hubVersion: c.hubVersion }); }
    catch (e) { return c.send(req, res, /** @type {any} */ (e)?.status === 413 ? 413 : 500, { error: String(/** @type {any} */ (e)?.message || e).slice(0, 200) }); }
    finally { busy = false; }
    if (!existsSync(made.file)) return c.send(req, res, 500, { error: "export file missing" });
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": statSync(made.file).size, "Content-Disposition": `attachment; filename="${basename(made.file)}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Export-Sha256": made.manifest.sha256 });
    pipeline(createReadStream(made.file), res, (err) => { if (err) req.suite?.log.warn("export download ended early", { err }); });   // closes the file when the client goes away
  } });

export async function routeExport(req, res, p, url, { db, DATA, send, allowedOrigin, hubVersion }) {
  if (p !== "/api/export" && p !== "/api/export/status" && p !== "/api/export/verify") return null;
  // a sensitive read: this PC only, and never on behalf of another site's page
  if (!isHost(clientAddress(req))) return send(req, res, 404, { error: "not found" });
  const origin = req.headers.origin;
  if (origin && !allowedOrigin(origin)) return send(req, res, 403, { error: `export from ${origin} is refused` });
  if (req.headers["sec-fetch-site"] === "cross-site") return send(req, res, 403, { error: "cross-site export is refused" });
  keepLegacyBody(req, p, undefined, [["/api/export/verify", 0]]);
  if (await exportRoutes.dispatch(req, res, p, { db, DATA, send, hubVersion })) return true;
  return send(req, res, 405, { error: "method not allowed" });
}
