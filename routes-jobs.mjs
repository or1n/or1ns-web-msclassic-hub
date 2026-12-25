import { BODY } from "./lib/body-shapes.mjs";
// Job queue and capture viewer routes (ROADMAP D8): one job read and report for the extension, the queue for the Jobs page, stop and retry, and the inert capture viewer.
import { join } from "node:path";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { statKey } from "./lib/db.mjs";
import { applyUpdate, claimJob, claimRetry, heartbeat, requeue, listQueue, missingDetail, queueView, requestRetry, requestStop } from "./lib/job-queue.mjs";
import { listCaptures, readCapture } from "./lib/capture-view.mjs";
import { jobOpenUrl } from "./routes-market-lib.mjs";

const ID = "([0-9a-f]{10})";
const hostOfJob = (job) => { try { return new URL(jobOpenUrl(job)).hostname; } catch { return null; } };
const withOpen = (v) => (v ? { ...v, open_url: (() => { try { return jobOpenUrl(v); } catch { return null; } })() } : null);

export const jobRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/jobs/queue", summary: "The newest jobs for the Jobs page: status, progress %, ETA, tries, stop and retry flags (no params or results). ?limit= up to 200.",
    handler: (req, res, c) => c.send(req, res, 200, { jobs: listQueue(c.db, { limit: Number(c.url.searchParams.get("limit")) || 50, openUrl: (v) => { try { return jobOpenUrl(v); } catch { return null; } } }) }) })
  .add({ method: "GET", path: `/api/jobs/:id${ID}`, summary: "One job with its queue state (tries, stop_requested, progress numbers, the checkpoint a retry resumes from).",
    handler: (req, res, c) => { const job = queueView(c.db, c.params.id); return job ? c.send(req, res, 200, { job }) : c.send(req, res, 404, { error: "unknown job" }); } })
  .add({ method: "POST", path: `/api/jobs/:id${ID}`, body: BODY["/api/jobs/report"], limit: 2 * 1024 * 1024, summary: "The extension reports a job: { status?, progress?, done?, total?, result?, checkpoint? }. A failed job goes back to pending with a back-off until its tries are used; the answer carries stop_requested.",
    handler: (req, res, c) => { const job = applyUpdate(c.db, c.params.id, c.body); return job ? c.send(req, res, 200, { job }) : c.send(req, res, 404, { error: "unknown job" }); } })
  .add({ method: "POST", path: `/api/jobs/:id${ID}/stop`, body: BODY["/api/jobs/stop"], summary: "Stop button: a pending job stops now, a running one is asked to stop and keeps what it read.",
    handler: (req, res, c) => { const job = requestStop(c.db, c.params.id); return job ? c.send(req, res, 200, { job: withOpen(job) }) : c.send(req, res, 404, { error: "unknown job" }); } })
  .add({ method: "POST", path: `/api/jobs/:id${ID}/retry`, body: BODY["/api/jobs/retry"], summary: "Retry button: a failed or stopped job goes back to pending with fresh tries; its checkpoint is kept so it resumes. Open its page to run it.",
    handler: (req, res, c) => { const job = requestRetry(c.db, c.params.id); return job ? c.send(req, res, 200, { job: withOpen(job) }) : c.send(req, res, 404, { error: "unknown job" }); } })
  .add({ method: "POST", path: `/api/jobs/:id${ID}/claim`, summary: "{ owner }: takes the job for one runner (3 min lease, renewed by heartbeat or a report with the same owner); 409 when another holds it or it is finished.",
    body: s.object({ owner: s.string({ min: 4, max: 80 }) }), limit: 1024,
    handler: (req, res, c) => { const job = claimJob(c.db, c.params.id, c.body.owner); return job ? c.send(req, res, 200, { job }) : c.send(req, res, 409, { error: "the job is finished, unknown or held by another runner" }); } })
  .add({ method: "POST", path: `/api/jobs/:id${ID}/heartbeat`, summary: "{ owner }: renews the lease; answers { ok, stop_requested, lease_lost? }.",
    body: s.object({ owner: s.string({ min: 4, max: 80 }) }), limit: 1024,
    handler: (req, res, c) => { const r = heartbeat(c.db, c.params.id, c.body.owner); return r ? c.send(req, res, 200, r) : c.send(req, res, 404, { error: "unknown job" }); } })
  .add({ method: "POST", path: `/api/jobs/:id${ID}/requeue`, summary: "{ owner }: gives a running job back (pending, due now, no try used, checkpoint kept).",
    body: s.object({ owner: s.string({ min: 4, max: 80 }) }), limit: 1024,
    handler: (req, res, c) => { const job = requeue(c.db, c.params.id, c.body.owner); return job ? c.send(req, res, 200, { job }) : c.send(req, res, 404, { error: "unknown job" }); } })
  .add({ method: "POST", path: "/api/jobs/next", summary: "{ host }: claims a retry that is due for that site (it becomes running at once), or { job: null }.",
    body: s.object({ host: s.string({ min: 3, max: 100 }), owner: s.optional(s.string({ min: 4, max: 80 })) }),
    handler: (req, res, c) => c.send(req, res, 200, { job: claimRetry(c.db, c.body.host, hostOfJob, Date.now(), c.body.owner ?? null) }) })
  .add({ method: "POST", path: "/api/jobs/missing-detail", limit: 512 * 1024, summary: "{ ids } -> { ids }: the items whose base stats and level the hub does not hold from cozy.markets yet (the equip-db option only_missing).",
    body: s.object({ ids: s.array(s.int({ min: 1, max: Number.MAX_SAFE_INTEGER }), { max: 20000 }) }),
    handler: (req, res, c) => c.send(req, res, 200, { ids: missingDetail(c.db, c.body.ids, statKey) }) })
  .add({ method: "GET", path: "/api/captures", summary: "Bodies the hub refused (data/quarantine), newest first: name, path, error, size. Read only.",
    handler: (req, res, c) => c.send(req, res, 200, { captures: listCaptures(join(c.DATA, "quarantine"), Number(c.url.searchParams.get("limit")) || 100) }) })
  .add({ method: "GET", path: "/api/captures/:name", summary: "One refused body as cleaned text (scripts, handlers, cookies and tokens removed, at most 100 KB). Show it as text only.",
    handler: (req, res, c) => { const cap = readCapture(join(c.DATA, "quarantine"), c.params.name); return cap ? c.send(req, res, 200, cap) : c.send(req, res, 404, { error: "unknown capture" }); } });
