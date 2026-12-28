// The character preview, drawn from the game extract (lib/avatar.mjs): no other site is asked for anything.
//   /api/avatar/look?skin=&hair=&face=&items=1,2   one PNG: stand pose, first frame
//   /api/avatar/part/<id>                           one PNG: a skin, hair or face on a bare head (for the pickers)
//   /api/avatar/looks                               the skins, hairs and faces in the extract, with names and genders
// Every input is a whole number in a fixed range; anything else is a 400.
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { createAvatarStore } from "./lib/avatar-store.mjs";

export const MAX_ITEMS = 16;
const RANGE = { skin: [2000, 2099], hair: [30000, 49999], face: [20000, 29999], item: [1000000, 1999999] };
const CACHE = "private, max-age=300, stale-while-revalidate=86400";
const stores = new Map();
const storeFor = (dir) => stores.get(dir) ?? stores.set(dir, createAvatarStore(dir)).get(dir);

/** A whole number in the range of its kind, or null. */
export function idIn(text, kind) {
  if (!/^[0-9]{4,7}$/.test(String(text ?? ""))) return null;
  const n = Number(text), [lo, hi] = RANGE[kind];
  return n >= lo && n <= hi ? n : null;
}

/** ?skin=&hair=&face=&items= -> { skin, hair, face, items } or { error }. */
export function lookQuery(sp) {
  for (const k of sp.keys()) if (!["skin", "hair", "face", "items"].includes(k) || sp.getAll(k).length > 1) return { error: "unknown or repeated parameter" };
  const q = { skin: idIn(sp.get("skin") ?? "2000", "skin"), hair: idIn(sp.get("hair") ?? "30000", "hair"), face: idIn(sp.get("face") ?? "20000", "face"), items: [] };
  if (q.skin == null || q.hair == null || q.face == null) return { error: "skin, hair and face must be game ids" };
  const list = sp.get("items") ? sp.get("items").split(",") : [];
  if (list.length > MAX_ITEMS) return { error: `at most ${MAX_ITEMS} items` };
  for (const text of list) {
    const id = idIn(text, "item");
    if (id == null) return { error: "items must be game item ids, separated by commas" };
    q.items.push(id);
  }
  return q;
}

const partKind = (text) => ["skin", "face", "hair"].find((k) => idIn(text, k) != null);
const NOT_READY = { error: "no character pictures yet: run the game extract" };

async function picture(req, res, send, bytes) {
  if (!bytes) return send(req, res, 404, NOT_READY);
  res.setHeader("Cache-Control", CACHE);
  return send(req, res, 200, bytes, "image/png", { tag: null });
}

/** Names and genders from data/game/looks.json for the ids that have pictures. */
export async function looksList(dir, index) {
  let game = null; try { game = JSON.parse(await readFile(join(dir, "game", "looks.json"), "utf8")); } catch { /* names are optional */ }
  const rows = (kind) => {
    const known = new Map((game?.[kind] || []).map((r) => [r.id, r]));
    return [...index[kind].keys()].sort((a, b) => a - b).map((id) => ({ id, name: known.get(id)?.name || null, gender: known.get(id)?.gender || null }));
  };
  return { available: true, skins: [...index.head.keys()].map((id) => id - 10000).sort((a, b) => a - b), hair: rows("hair"), face: rows("face") };
}

/** @param {ReturnType<typeof import("../../../shared/node/route-table.mjs").createRouteTable>} table */
export function addAvatarRoutes(table) {
  return table
    .add({ method: "GET", path: "/api/avatar/look", summary: "The character as one PNG from the game files: ?skin=&hair=&face=&items= (game ids, at most 16 items)", handler: async (req, res, c) => {
      const q = lookQuery(new URL(req.url, "http://x").searchParams);
      if ("error" in q) return c.send(req, res, 400, q);
      return picture(req, res, c.send, await storeFor(c.DATA).look(q));
    } })
    .add({ method: "GET", path: "/api/avatar/part/:id", summary: "One skin, hair or face as a PNG from the game files, on a bare head", handler: async (req, res, c) => {
      const kind = partKind(c.params.id);
      if (!kind) return c.send(req, res, 400, { error: "id must be a skin, hair or face id" });
      return picture(req, res, c.send, await storeFor(c.DATA).part(Number(c.params.id)));
    } })
    .add({ method: "GET", path: "/api/avatar/looks", summary: "Skins, hairs and faces the game extract can draw, with names and genders", handler: async (req, res, c) => {
      const index = await storeFor(c.DATA).index();
      return c.send(req, res, 200, index ? await looksList(c.DATA, index) : { available: false, skins: [], hair: [], face: [] });
    } });
}
