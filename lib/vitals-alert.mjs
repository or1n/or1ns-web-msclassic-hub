// HP and MP alerts (Maple Watch M4): threshold in percent, the potion picture (a game item id) and the key to press. Pure: validation and the pick list.
// The decision itself (below / above, cleared at once) is formulas/watch-threshold.mjs, shared with the buff alerts.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const KINDS = ["hp", "mp"];
const clampInt = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);
const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);

/** One alert, complete and bounded. itemId 0 = no picture chosen; icon is the hub's picture path for that item. */
export function normalizeAlert(kind, raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const itemId = clampInt(r.itemId, 0, 999999999, 0);
  return { on: r.on === true, below: clampInt(r.below, 1, 99, kind === "hp" ? 30 : 20), itemId, icon: itemId ? `/data/icons/game/${itemId}.png` : "", key: text(r.key, 12), text: text(r.text, 40) || (kind === "hp" ? "Low HP" : "Low MP") };
}
export const normalizeAlerts = (raw) => ({ hp: normalizeAlert("hp", raw?.hp), mp: normalizeAlert("mp", raw?.mp) });

/** Use items that restore HP or MP, from the game extract: [{ id, name, hp, mp, hpPct, mpPct, icon }], at most `limit`. kind "hp" | "mp" | "" (both). */
export async function restoreItems(DATA, { kind = "", q = "", limit = 100 } = {}) {
  const all = await readFile(join(DATA, "game", "items.json"), "utf8").then(JSON.parse, () => []), out = [];
  const needle = String(q).toLowerCase().slice(0, 40), cap = Math.max(1, Math.min(200, limit));
  for (const x of Array.isArray(all) ? all : Object.values(all)) {
    if (x?.kind !== "Consume" || !x.spec || !x.name) continue;
    const sp = x.spec, hp = Number(sp.hp) || 0, mp = Number(sp.mp) || 0, hpPct = Number(sp.hpR) || 0, mpPct = Number(sp.mpR) || 0;
    const gives = { hp: hp > 0 || hpPct > 0, mp: mp > 0 || mpPct > 0 };
    if (!gives.hp && !gives.mp) continue;
    if (kind && !gives[kind]) continue;
    if (needle && !String(x.name).toLowerCase().includes(needle)) continue;
    out.push({ id: x.id, name: String(x.name).slice(0, 60), hp, mp, hpPct, mpPct, icon: `/data/icons/game/${x.id}.png` });
    if (out.length >= cap) break;
  }
  return out;
}
