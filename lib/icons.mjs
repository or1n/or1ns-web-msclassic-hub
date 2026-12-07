// Finds the game id and a picture for every item that has none, by exact name on maplestory.io (the game's own item list), and saves the picture
// next to the other icons (data/icons/maplestory/<gameId>.png) so every app can show it without asking the internet again.
import { mkdir, writeFile, access } from "node:fs/promises";
import { join } from "node:path";
const API = "https://maplestory.io/api/GMS";
const VERSIONS = ["255", "83"];                       // newest first: Classic World cash items are newer than v83
const exists = (f) => access(f).then(() => true, () => false);
async function find(name) {
  for (const v of VERSIONS) {
    try {
      const r = await fetch(`${API}/${v}/item?searchFor=${encodeURIComponent(name)}&count=8`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const hit = (await r.json()).find((x) => String(x.name).toLowerCase() === name.toLowerCase());
      if (hit) return { id: hit.id, version: v };
    } catch { /* try the next version */ }
  }
  return null;
}
export async function resolveIcons(db, DATA, { limit = 150, only = null, ids = null } = {}) {
  const dir = join(DATA, "icons", "maplestory"); await mkdir(dir, { recursive: true });
  const base = "SELECT id, name, game_id FROM items WHERE (icon_url IS NULL OR icon_url = '')";
  const one = db.prepare(base + " AND id = ?");
  const rows = only ? one.all(only)
    : Array.isArray(ids) ? ids.slice(0, limit).flatMap((i) => one.all(Number(i)))
    : db.prepare(base + " AND (icon_source IS NULL OR icon_source NOT LIKE 'missing:%') ORDER BY (site_category = 'Equip') DESC, id LIMIT ?").all(limit);
  const miss = db.prepare("UPDATE items SET icon_source = 'missing:maplestory.io' WHERE id = ?");
  let found = 0, missed = 0, meowdb = 0;
  const upd = db.prepare("UPDATE items SET game_id = COALESCE(game_id, ?), icon_url = ?, icon_source = ? WHERE id = ?");
  // meowdb's picture of the same game id: the browser loads it directly (meowdb refuses server-side downloads).
  const viaMeowdb = (r, gameId) => { upd.run(gameId, `https://cdn.meowdb.com/icons/${gameId}.png`, "meowdb", r.id); meowdb++; found++; };
  const queue = [...rows];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let r; (r = queue.shift()); ) {
      const hit = r.game_id ? { id: r.game_id, version: "255" } : await find(r.name);
      if (!hit) { missed++; miss.run(r.id); continue; }
      const file = join(dir, hit.id + ".png");
      try {
        if (!(await exists(file))) {
          let res = await fetch(`${API}/${hit.version}/item/${hit.id}/icon`, { signal: AbortSignal.timeout(15000) });
          if (!res.ok && hit.version !== "83") res = await fetch(`${API}/83/item/${hit.id}/icon`, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) { viaMeowdb(r, hit.id); continue; }
          await writeFile(file, Buffer.from(await res.arrayBuffer()));
        }
        upd.run(hit.id, `/data/icons/maplestory/${hit.id}.png`, "maplestory.io", r.id); found++;
      } catch { viaMeowdb(r, hit.id); }
    }
  }));
  const left = db.prepare("SELECT COUNT(*) AS n FROM items WHERE icon_url IS NULL OR icon_url = ''").get().n;
  const total = db.prepare("SELECT COUNT(*) AS n FROM items").get().n;
  return { tried: rows.length, found, meowdb, missed, left, total, noName: db.prepare("SELECT COUNT(*) AS n FROM items WHERE (icon_url IS NULL OR icon_url = '') AND icon_source LIKE 'missing:%'").get().n };
}
