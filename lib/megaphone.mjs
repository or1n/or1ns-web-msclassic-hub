import { cols } from "./fields.mjs";
// Megaphone prices from kerning.gg (the extension sends the text of an open item panel): the 7-day median asked and offered
// in megaphones and how many players shouted, per item. Players shouting to buy against to sell is a demand signal.
import { nameKey } from "./db.mjs";

const num = (s) => { const m = /^([\d.,]+)\s*([kmb]?)$/i.exec(String(s).trim()); if (!m) return null; return Math.round(parseFloat(m[1].replace(/,/g, "")) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] || 1)); };
const ensure = (db) => db.exec(`CREATE TABLE IF NOT EXISTS megaphone (name_key TEXT PRIMARY KEY, name TEXT, sell_median INTEGER, sell_players INTEGER,
  buy_median INTEGER, buy_players INTEGER, shouted_by INTEGER, url TEXT, captured_at TEXT)`);

export function parsePanel(text) {
  const t = String(text).replace(/\s+/g, " ");
  const m = /(?:Post free smega )?([^·•\n]+?) (?:Weapons|Armor|Accessories|Scrolls|Stars & Arrows|Potions|NX|Etc) \S shouted by ([\d,]+) players.*?Selling 7-day median (\S+) (\d+) players Buying 7-day median (\S+) (\d+) players/.exec(t);
  if (!m) return null;
  return { name: m[1].trim(), shouted_by: Number(m[2].replace(/,/g, "")), sell_median: num(m[3]), sell_players: +m[4], buy_median: num(m[5]), buy_players: +m[6] };
}

export function saveMegaphone(db, { url, text }) {
  ensure(db); const r = parsePanel(text); if (!r) return { ok: false, error: "no item panel in the text" };
  db.prepare(`INSERT OR REPLACE INTO megaphone VALUES (?,?,?,?,?,?,?,?,?)`).run(nameKey(r.name), r.name, r.sell_median, r.sell_players, r.buy_median, r.buy_players, r.shouted_by, url || null, new Date().toISOString());
  return { ok: true, ...r };
}

export function megaphoneFor(db, name) { ensure(db); return db.prepare(`SELECT ${cols("megaphone")} FROM megaphone WHERE name_key = ?`).get(nameKey(name)) || null; }
export function megaphoneAll(db) { ensure(db); return db.prepare(`SELECT ${cols("megaphone")} FROM megaphone ORDER BY captured_at DESC`).all(); }
