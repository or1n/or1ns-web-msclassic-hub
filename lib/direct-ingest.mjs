// Direct filing of the datasets the old page-capture route used to rebuild. The extension posts declared fields; nothing here reads a saved page.
// Each dataset is one tidy JSON file in data/reference/ (same plain shape the readers already use), written atomically (temp file, then rename).
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { cleanRecipe } from "./crafting.mjs";
import { npcPrices } from "./npc-shops.mjs";
import { buildLooksCatalog } from "./fashion.mjs";
import { readOwnerFile, badFile } from "./owner-file.mjs";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v, max = 300) => (typeof v === "string" ? v.slice(0, max) : null);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

/** Atomic write: a crash never leaves half a file. */
export function writeJsonAtomic(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + ".tmp"; writeFileSync(tmp, JSON.stringify(data)); renameSync(tmp, file);
}

/** @param {any} body { source?, captured_at?, recipes: [{ discipline, kind, level, name, exp, ingredients: [{ name, qty }], cost, available, makes? }] } */
export function fileCrafting(DATA, body) {
  const recipes = list(body.recipes, 5000).map((r) => cleanRecipe({
    discipline: str(r?.discipline, 40), kind: str(r?.kind, 40), level: num(r?.level), name: str(r?.name, 200) || "", exp: num(r?.exp),
    ingredients: list(r?.ingredients, 40).map((i) => ({ name: str(i?.name, 200) || "", qty: num(i?.qty) ?? 1 })).filter((i) => i.name),
    cost: num(r?.cost), available: r?.available !== false, ...(num(r?.makes) ? { makes: num(r.makes) } : {}),
  })).filter((r) => r.name && r.discipline && r.cost != null);
  if (!recipes.length) return { ok: false, error: "no usable recipes" };
  writeJsonAtomic(join(DATA, "reference", "crafting.json"), { captured_at: str(body.captured_at, 40) || new Date().toISOString(), source: str(body.source, 500) || "https://meowdb.com/msclassic/crafting", recipes });
  return { ok: true, recipes: recipes.length, disciplines: new Set(recipes.map((r) => r.discipline)).size };
}

/** @param {any} body { source?, captured_at?, shops: [{ town, title, price_set, map, active, items: [{ name, price, rank, gender }] }] } */
export function fileNpcShops(DATA, body) {
  const shops = list(body.shops, 3000).map((s) => ({
    town: str(s?.town, 200), title: str(s?.title, 200) || "", price_set: str(s?.price_set, 100), map: str(s?.map, 300),
    items: list(s?.items, 2000).map((i) => ({ name: str(i?.name, 200) || "", price: num(i?.price), rank: i?.rank ?? null, gender: str(i?.gender, 20) })).filter((i) => i.name && i.price != null),
    active: s?.active !== false,
  })).filter((s) => s.title);
  if (!shops.length) return { ok: false, error: "no usable shops" };
  writeJsonAtomic(join(DATA, "reference", "npc-shops.json"), { captured_at: str(body.captured_at, 40) || new Date().toISOString(), source: str(body.source, 500) || "https://meowdb.com/msclassic/npc-shops", shops, cheapest: npcPrices(shops) });
  return { ok: true, shops: shops.length, items: shops.reduce((a, s) => a + s.items.length, 0) };
}

/** @param {any} body { source?, rows: [{ kind: "hair"|"face", gender, name, source: "starter"|"mystery"|"signature", period, rate }] } Replaces the lists the rows cover, keeps starters. */
export function fileLooksAvailable(DATA, body) {
  const rows = list(body.rows, 20000).map((r) => ({ kind: r?.kind === "face" ? "face" : "hair", gender: r?.gender === "female" ? "female" : "male", name: str(r?.name, 200) || "", source: ["starter", "mystery", "signature"].includes(r?.source) ? r.source : "mystery", period: num(r?.period), rate: num(r?.rate) })).filter((r) => r.name);
  if (!rows.length) return { ok: false, error: "no usable rows" };
  const file = join(DATA, "reference", "looks-available.json"), { data: have, bad } = readOwnerFile(file, { rows: [] });
  if (bad) return { ok: false, error: badFile(file).message };
  const starters = have.rows.filter((r) => r.source === "starter");
  const fresh = rows.filter((r) => r.source !== "starter");
  const older = have.rows.filter((r) => r.source !== "starter" && !fresh.some((x) => x.source === r.source && x.period === r.period && x.kind === r.kind && x.gender === r.gender));
  const newStarters = rows.filter((r) => r.source === "starter");
  writeJsonAtomic(file, { updated_at: new Date().toISOString(), source: str(body.source, 500) || "https://msclassicfashion.com/en/beauty", rows: [...(newStarters.length ? newStarters : starters), ...older, ...fresh] });
  return { ok: true, rows: fresh.length + newStarters.length };
}

/** @param {any} body { items?: [{ id, ... }], crates?: [{ id, opensOn, ... }], beauty?: [{ kind, period, opensOn, pools }] } merged by id / key into fashion-items.json and fashion-releases.json, then the hair and face catalog is rebuilt. */
export function fileFashion(DATA, body) {
  const items = list(body.items, 50000).filter((x) => x && x.id != null), crates = list(body.crates, 5000).filter((x) => x && x.id != null), beauty = list(body.beauty, 5000).filter((x) => x && x.kind);
  if (!items.length && !crates.length && !beauty.length) return { ok: false, error: "nothing to file" };
  const ref = join(DATA, "reference"), now = new Date().toISOString();
  const itemsRead = readOwnerFile(join(ref, "fashion-items.json"), { source: "https://msclassicfashion.com/", items: [] });
  const relRead = readOwnerFile(join(ref, "fashion-releases.json"), { source: "https://msclassicfashion.com/en/mystery", crates: [], beauty: [] });
  if (itemsRead.bad || relRead.bad) return { ok: false, error: badFile(join(ref, itemsRead.bad ? "fashion-items.json" : "fashion-releases.json")).message };
  const fi = itemsRead.data, fr = relRead.data;
  if (items.length) { const m = new Map(fi.items.map((x) => [x.id, x])); for (const x of items) m.set(x.id, x); writeJsonAtomic(join(ref, "fashion-items.json"), { ...fi, updated_at: now, items: [...m.values()] }); }
  if (crates.length || beauty.length) {
    const c = new Map(fr.crates.map((x) => [x.id + "|" + x.opensOn, x])); for (const x of crates) c.set(x.id + "|" + x.opensOn, x);
    const b = new Map(fr.beauty.map((x) => [x.kind + "|" + (x.period ?? "") + "|" + (x.opensOn ?? ""), x])); for (const x of beauty) b.set(x.kind + "|" + (x.period ?? "") + "|" + (x.opensOn ?? ""), x);
    writeJsonAtomic(join(ref, "fashion-releases.json"), { ...fr, updated_at: now, crates: [...c.values()], beauty: [...b.values()] });
  }
  const looks = buildLooksCatalog(DATA);
  return { ok: true, items: items.length, crates: crates.length, beauty: beauty.length, looks };
}
