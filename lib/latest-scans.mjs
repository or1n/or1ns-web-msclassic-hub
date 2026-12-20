// GET /api/market/latest: the newest saved scan of every item (moved out of server.mjs, no change in what it does).
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isHost, clientAddress } from "../../../../shared/node/guard.mjs";
import { pageParams, cursorAt } from "../../../../shared/node/paging.mjs";

export function createLatestScans({ send, DATA }) {
  // Latest 24-hour scan of every item, for the pages that still read the raw archive.
  // B3: the newest scan file of every item, found once per 15 s (a directory walk of thousands of folders), then read page by page
  let latestIndexCache = { at: 0, rows: /** @type {Array<{ id: string, dir: string, file: string, scans: number }>} */ ([]) };
  async function latestIndex() {
    if (Date.now() - latestIndexCache.at < 15000) return latestIndexCache.rows;
    const root = join(DATA, "cozy-markets", "items");
    let ids = [];
    try { ids = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* no scans yet */ }
    const rows = [];
    for (const id of ids) {
      const dir = join(root, id), files = (await readdir(dir)).filter((x) => x.endsWith(".json")).sort();
      if (files.length) rows.push({ id, dir, file: files[files.length - 1], scans: files.length });
    }
    rows.sort((p, q) => Number(p.id) - Number(q.id) || p.id.localeCompare(q.id));
    latestIndexCache = { at: Date.now(), rows };
    return rows;
  }

  /** GET /api/market/latest?limit=&cursor=: { items, total, next_cursor }. Pages of up to 2000 items on this PC (default 200), 100 for anyone else, and a byte budget (4 MiB here, 256 KiB elsewhere). */
  async function latestScans(req, res, url) {
    const loopback = isHost(clientAddress(req)), budget = loopback ? 4 * 1024 * 1024 : 256 * 1024;
    const { limit, offset } = pageParams(url, { loopback, defaultLimit: 200, maxLoopback: 2000 });
    const rows = await latestIndex(), items = []; let bytes = 2, i = offset;
    for (; i < rows.length && items.length < limit; i++) {
      const r = rows[i], record = JSON.parse(await readFile(join(r.dir, r.file), "utf8")), one = { item_id: Number(r.id), file: r.file, scans: r.scans, record }, n = JSON.stringify(one).length + 1;
      if (items.length && bytes + n > budget) break;
      items.push(one); bytes += n;
    }
    return send(req, res, 200, { items, total: rows.length, next_cursor: i < rows.length ? cursorAt(i) : null });
  }
  return { latestScans };
}
