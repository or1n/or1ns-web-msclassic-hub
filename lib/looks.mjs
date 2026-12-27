// Hair and face lists for /api/looks-catalog and /api/looks-available. Ids, names, genders, starters and coupon pools come from the game
// extract (data/game/looks.json). The msclassicfashion.com files only add what the client does not hold: past and numbered rotations ("Period N") and rates.
const GAME_SOURCE = "MapleStory Classic game files";
const TAG = { starter: "Starter", signature: "Signature", mystery: "Mystery" };
const bare = (name) => String(name).replace(/ (Hair|Face)$/i, "");

function index(game) {
  const map = new Map();
  for (const kind of ["hair", "face"]) for (const r of game?.[kind] || []) map.set(r.id, { ...r, kind });
  return map;
}

/** { updated_at, source, rows: [{ id, name, tag, kind, gender }] }; the site file alone when there is no extract, null when there is neither. */
export function looksCatalog(game, site) {
  if (!game?.pools) return site ?? null;
  const by = index(game), rows = [], seen = new Set();
  const add = (id, tag) => { const r = by.get(Number(id)); if (!r?.name || !r.gender || seen.has(r.id)) return; seen.add(r.id); rows.push({ id: r.id, name: r.name, tag, kind: r.kind, gender: r.gender }); };
  for (const source of ["starter", "signature", "mystery"]) for (const id of game.pools[source] || []) add(id, TAG[source]);
  for (const r of site?.rows || []) if (!Array.isArray(r)) add(r.id, r.tag);
  return { updated_at: site?.updated_at ?? null, source: GAME_SOURCE, rows };
}

/** { updated_at, source, rows: [{ kind, gender, name, source, period, rate }] } */
export function looksAvailable(game, site) {
  if (!game?.pools) return site ?? null;
  const by = index(game), rows = new Map();
  const key = (r) => [r.source, r.kind, r.gender, bare(r.name).toLowerCase()].join("|");
  for (const source of ["starter", "mystery", "signature"]) for (const id of game.pools[source] || []) {
    const g = by.get(id); if (!g?.name || !g.gender) continue;
    const row = { kind: g.kind, gender: g.gender, name: bare(g.name), source, period: null, rate: null };
    rows.set(key(row), row);
  }
  for (const r of site?.rows || []) {
    const have = rows.get(key(r));
    if (!have) rows.set(key(r), r);
    else Object.assign(have, { period: r.period ?? null, rate: r.rate ?? null });
  }
  return { updated_at: site?.updated_at ?? null, source: GAME_SOURCE, rows: [...rows.values()] };
}
