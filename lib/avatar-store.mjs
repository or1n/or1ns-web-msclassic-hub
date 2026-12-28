// Reads the extracted sprites (data/game/sprites.json + data/sprites, written by tools/wz/extract-sprites.mjs) and hands the parts of
// one character to the composer (lib/avatar.mjs). Ids in, PNG out; file names only ever come from the manifest. Nothing is fetched.
import { readFile, stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { decodePng } from "./png-lite.mjs";
import { encodePng } from "../tools/wz/image.mjs";
import { chooseEquips, compose, categoryOf } from "./avatar.mjs";

/** The room around the body's origin that every full picture has. */
export const FRAME = { left: -48, top: -84, right: 48, bottom: 12 };
const SKIN_BASE = 2000, HEAD_BASE = 12000, KEEP = 300;
const EAR = "humanEar";   // the other ears in the head file belong to other races
const FALLBACK_Z = { 100: "cap", 101: "accessoryFace", 102: "accessoryEye", 103: "accessoryEar" };

/** One manifest entry -> { kind, id, key, name } by its file path, or null. */
function placeOf(file) {
  const s = String(file).split("/");
  const name = s[s.length - 1].replace(/[.]png$/, "");
  if (s[0] === "character" && s[1] === "skin") {
    if (s[3] === "front") return { kind: "head", id: Number(s[2]), name };
    // character/skin/<id>/<pose>/<pose>/<frame>/<part>.png (the extractor repeats the pose folder)
    return s.length === 7 && s[5] === "0" ? { kind: "body", id: Number(s[2]), key: s[3], name } : null;
  }
  if (s[0] === "character" && (s[1] === "hair" || s[1] === "face") && s[3] === "default") {
    // .../default/default/<part>.png, or .../default/default/hairShade/<skin>.png
    return { kind: s[1], id: Number(s[2]), name: s.length === 7 ? s[5] + "/" + name : name };
  }
  if (s[0] === "items" && s[1] === "equip") {
    // items/equip/<id>/[<weapon type>/](stand1/0|stand2/0|default)/<part>.png
    const rest = s.slice(3, -1);
    const sub = /^[0-9]+$/.test(rest[0]) ? rest.shift() : "";
    const pose = rest[0];
    if (pose !== "stand1" && pose !== "stand2" && pose !== "default") return null;
    if (rest.length !== (pose === "default" ? 1 : 2)) return null;
    return { kind: "equip", id: Number(s[2]), key: sub + "|" + pose, name };
  }
  return null;
}

/** The manifest -> what the composer needs, or null when the extract is older than joint points (run the extract again). */
export function indexManifest(manifest) {
  const zmap = manifest?.character?.zmap, smap = manifest?.character?.smap;
  if (!Array.isArray(zmap) || !smap) return null;
  const out = { zmap, smap, body: new Map(), head: new Map(), hair: new Map(), face: new Map(), equip: new Map() };
  const of = (map, id, make) => map.get(id) ?? map.set(id, make()).get(id);
  for (const e of manifest.entries || []) {
    if (!e.map) continue;
    const p = placeOf(e.file);
    if (!p || !Number.isInteger(p.id)) continue;
    const part = { file: e.file, name: p.name, z: String(e.z ?? ""), map: e.map, ox: e.originX, oy: e.originY };
    if (p.kind === "body") of(of(out.body, p.id, () => new Map()), p.key, () => []).push(part);
    else if (p.kind === "head") of(out.head, p.id, () => []).push(part);
    else if (p.kind === "equip") {
      const item = of(out.equip, p.id, () => ({ vslot: "", stand: 0, looks: new Map() }));
      item.vslot = e.vslot || item.vslot;
      item.stand = e.stand || item.stand;
      of(item.looks, p.key, () => []).push(part);
    } else of(out[p.kind], p.id, () => []).push(part);
  }
  return out;
}

/** The parts of an equip for one pose: the pose itself, else the other standing pose, else the pose-less look. */
function lookFor(item, pose, sub = "") {
  return item.looks.get(sub + "|" + pose) ?? item.looks.get(sub + "|" + (pose === "stand1" ? "stand2" : "stand1")) ?? item.looks.get(sub + "|default") ?? [];
}

const skinIndex = (skin) => skin - SKIN_BASE;
const headParts = (index, skin) => (index.head.get(HEAD_BASE + skinIndex(skin)) ?? []).filter((p) => p.name === "head" || p.name === EAR);
/** Hair shading comes once per skin colour. */
const hairParts = (parts, skin) => parts.filter((p) => !p.name.startsWith("hairShade/") || p.name === "hairShade/" + (parts.some((q) => q.name === "hairShade/" + skinIndex(skin)) ? skinIndex(skin) : 0));

/**
 * The part list of a character: body first, then what hangs on it. A missing piece is left out, never replaced by another.
 * @returns {{ parts: any[], equips: any[] } | null} null when the skin itself is not in the extract
 */
export function characterParts(index, { skin, hair, face, items = [] }) {
  const chosen = chooseEquips(items).filter((e) => index.equip.has(e.id));
  const weapon = chosen.find((e) => e.rank && categoryOf(e.id) >= 130);
  const pose = weapon && index.equip.get(weapon.id).stand === 2 ? "stand2" : "stand1";
  const bodies = index.body.get(SKIN_BASE + skinIndex(skin));
  const body = bodies?.get(pose) ?? bodies?.get("stand1");
  if (!body) return null;
  const order = ["body", "arm"];
  const parts = [...body].sort((a, b) => (order.indexOf(a.name) + 1 || 9) - (order.indexOf(b.name) + 1 || 9));
  parts.push(...headParts(index, skin), ...(index.face.get(face) ?? []), ...hairParts(index.hair.get(hair) ?? [], skin));
  const equips = [];
  for (const e of chosen) {
    let item = index.equip.get(e.id), look = null;
    // a cash weapon has one look per weapon type: the worn weapon's type picks it
    const cover = e.cover && index.equip.get(e.cover);
    if (cover) { const c = lookFor(cover, pose, String(categoryOf(e.id) % 100)); if (c.length) { look = c; item = cover; } }
    look ??= lookFor(item, pose);
    const fallback = FALLBACK_Z[categoryOf(e.id)];
    for (const p of look) if (p.name !== "effect") parts.push({ ...p, z: index.zmap.includes(p.z) ? p.z : fallback ?? p.z, owner: e.id, rank: e.rank });
    equips.push({ id: e.id, rank: e.rank, vslot: item.vslot });
  }
  return { parts, equips };
}

/** One piece for a picker: a skin is the bare head, hair and face are drawn on the bare head of the first skin. */
export function pieceParts(index, id) {
  const kind = id >= 30000 ? "hair" : id >= 20000 ? "face" : "skin";
  const skin = kind === "skin" ? id : SKIN_BASE;
  const head = headParts(index, skin);
  if (!head.length) return null;
  if (kind === "skin") return { parts: head, equips: [] };
  const own = index[kind].get(id);
  if (!own) return null;
  return { parts: [...head, ...(kind === "hair" ? hairParts(own, skin) : own)], equips: [] };
}

/** The store over one data folder: the manifest is read again when it changes; finished pictures are kept in memory. */
export function createAvatarStore(dataDir) {
  const manifest = join(dataDir, "game", "sprites.json"), sprites = resolve(dataDir, "sprites");
  let stamp = "", index = null, loading = null;
  const pictures = new Map(), decoded = new Map();
  const keep = (map, key, value) => { map.set(key, value); if (map.size > KEEP) map.delete(map.keys().next().value); return value; };

  async function load() {
    let s; try { s = await stat(manifest); } catch { stamp = ""; index = null; return null; }
    const now = s.mtimeMs + ":" + s.size;
    if (now === stamp) return index;
    loading ??= readFile(manifest, "utf8").then((text) => { index = indexManifest(JSON.parse(text)); stamp = now; pictures.clear(); decoded.clear(); })
      .catch(() => { index = null; }).finally(() => { loading = null; });
    await loading;
    return index;
  }

  async function pixels(part) {
    let p = decoded.get(part.file);
    if (!p) {
      const file = resolve(sprites, part.file);
      if (!file.startsWith(sprites + sep)) return null;
      try { const d = decodePng(await readFile(file)); p = keep(decoded, part.file, { width: d.width, height: d.height, rgba: d.data }); } catch { return null; }
    }
    return { ...part, ...p };
  }

  async function render(key, choose, options) {
    const idx = await load();
    if (!idx) return null;
    if (pictures.has(key)) return pictures.get(key);
    const chosen = choose(idx);
    if (!chosen) return null;
    const parts = (await Promise.all(chosen.parts.map(pixels))).filter(Boolean);
    const out = compose(parts, { zmap: idx.zmap, smap: idx.smap, equips: chosen.equips, ...options });
    return out ? keep(pictures, key, encodePng(out.rgba, out.width, out.height)) : null;
  }

  return {
    ready: async () => !!(await load()),
    index: load,
    /** PNG bytes of a whole character, or null. */
    look: (q) => render(`look|${q.skin}|${q.hair}|${q.face}|${q.items.join(",")}`, (idx) => characterParts(idx, q), { frame: FRAME }),
    /** PNG bytes of one skin, hair or face, or null. */
    part: (id) => render("part|" + id, (idx) => pieceParts(idx, id), { pad: 1 }),
  };
}
