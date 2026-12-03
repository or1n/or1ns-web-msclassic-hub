// Hub routes for rules, alerts, data gaps and meowdb item cards.
import { readFile, writeFile, mkdir, readdir, rename } from "node:fs/promises";
import { join, dirname } from "node:path";
import { parseItemCard } from "./lib/item-card.mjs";
import { evaluateRules, dataGaps } from "./lib/rules.mjs";
import { readCatalog } from "./routes-catalog.mjs";

async function json(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; }
}
async function writeJson(file, value) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify(value, null, 1) + "\n", "utf8");
  await rename(file + ".tmp", file);
}

export async function loadScans(dataRoot) {
  const root = join(dataRoot, "cozy-markets", "items");
  const out = [];
  let ids = [];
  try { ids = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return out; }
  for (const id of ids) {
    const files = (await readdir(join(root, id))).filter((f) => f.endsWith(".json")).sort();
    if (!files.length) continue;
    out.push({ item_id: Number(id), record: JSON.parse(await readFile(join(root, id, files[files.length - 1]), "utf8")) });
  }
  return out;
}

async function loadCards(dataRoot) {
  const dir = join(dataRoot, "reference", "meowdb");
  const map = new Map();
  let files = [];
  try { files = await readdir(dir); } catch { return map; }
  for (const f of files.filter((x) => x.endsWith(".json"))) {
    const card = JSON.parse(await readFile(join(dir, f), "utf8"));
    if (card.item_id) map.set(Number(card.item_id), card);
  }
  return map;
}

export async function routeData(req, res, p, { DATA, send, readBody }) {
  const rulesFile = join(DATA, "rules", "rules.json");
  if (req.method === "GET" && p === "/api/rules") return send(req, res, 200, await json(rulesFile, { rules: [] }));
  if (req.method === "POST" && p === "/api/rules") {
    const body = JSON.parse(await readBody(req));
    if (!Array.isArray(body.rules)) return send(req, res, 400, { error: "expected { rules: [...] }" });
    await writeJson(rulesFile, { rules: body.rules });
    return send(req, res, 200, { ok: true, count: body.rules.length });
  }
  if (req.method === "GET" && p === "/api/alerts") {
    const rules = await json(rulesFile, { rules: [] });
    const scans = await loadScans(DATA);
    const cat = await readCatalog(DATA);
    return send(req, res, 200, evaluateRules(rules.rules, scans, cat.items));
  }
  if (req.method === "GET" && p === "/api/data-gaps") {
    const scans = await loadScans(DATA);
    const cat = await readCatalog(DATA);
    const cards = await loadCards(DATA);
    return send(req, res, 200, { gaps: dataGaps(cat.items, scans, cards), cards: cards.size });
  }
  if (req.method === "POST" && p === "/api/meowdb/card") {
    const body = JSON.parse(await readBody(req));
    const card = parseItemCard(body.html, { url: body.url || null, capturedAt: new Date().toISOString() });
    if (!card.item_id) return send(req, res, 400, { error: "could not find the item number on the card" });
    // meowdb asks for permission and credit before its data is used. Stored with that status until you confirm.
    card.permission_status = "unconfirmed: email meowdb.com before use, and credit meowdb";
    await writeJson(join(DATA, "reference", "meowdb", `item-${card.item_id}.json`), card);
    return send(req, res, 200, { ok: true, item_id: card.item_id, name: card.name, missing: card.missing });
  }
  return null;
}
