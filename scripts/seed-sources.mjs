// Seeds the sources table: every site we use, its robots.txt result and how we may read it.
// The robots results come from data/research/robots/SUMMARY.md (fetched 3 Dec 2026).
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../lib/db.mjs";

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "data");
const db = openDb(join(DATA, "msclassic.db"));
const now = new Date().toISOString();
const SOURCES = [
  ["cozy-markets", "cozy.markets", "https://cozy.markets/", "allowed", "browse only, 100 ms steps", "Browse: pages you open; extension scans with 100 ms steps"],
  ["meso-watch", "meso.watch", "https://meso.watch/", "crawling forbidden (robots.txt)", "your CSV exports only", "No automated reading of its data files"],
  ["meowdb", "meowdb.com", "https://meowdb.com/msclassic", "403 to robots (blocks automation)", "meowdb.com; credit meowdb", "Item cards only from pages you open; permission emailed, credit required"],
  ["henesys-gg", "henesys.gg", "https://henesys.gg/", "allowed", "check terms before reuse", "Browse only, 100 ms steps"],
  ["henesys-store", "henesys.store", "https://henesys.store/", "allowed except /pricing, /monitoring/", "check terms", "Browse only"],
  ["kerning-gg", "kerning.gg", "https://kerning.gg/", "allowed except /sell, /buy, /my-listings, /offers, /settings", "check terms", "Browse only (megaphone data)"],
  ["msclassic-fashion", "msclassicfashion.com", "https://msclassicfashion.com/en", "allowed except /api/auth, /api/account, /api/admin, /api/fashion/outfits, /api/fashion/share/", "check terms", "Browse only (UI reference)"],
  ["nexon", "www.nexon.com", "https://www.nexon.com/maplestory/", "allowed (rule only for AdsBot)", "Nexon terms", "Browse only (crate and rate pages)"],
  ["msclassic-wiki", "msclassic.wiki", "https://msclassic.wiki/", "allowed except /admin/, /mod/, /account/", "check terms", "Browse only"],
  ["fandom-wiki", "maplestory.fandom.com", "https://maplestory.fandom.com/wiki/MapleStory_Classic_World", "403 to robots (blocks automation)", "CC BY-SA on Fandom", "Browse only"],
  ["msclassic-world", "msclassic.world", "https://msclassic.world/en/", "allowed (no rule)", "check terms", "Browse only"],
  ["cw-wiki", "cw-wiki.com", "https://cw-wiki.com/", "allowed except /api/", "check terms", "Browse only"],
  ["maplestorywiki-net", "maplestorywiki.net", "https://maplestorywiki.net/w/Classic_World", "allowed except Bucket pages", "check terms", "Browse only"],
  ["maplestoryclassicwiki", "maplestoryclassicwiki.com", "https://maplestoryclassicwiki.com/", "allowed (no rule)", "check terms", "Browse only"],
  ["maplestorymarket", "maplestorymarket.com", "https://maplestorymarket.com/", "allowed (no rule)", "check terms", "Browse only"],
  ["maplestory-io", "maplestory.io", "https://maplestory.io/", "game data API (not used for Classic IDs: they do not match)", "check terms", "Reference only"],
];
const up = db.prepare(`INSERT INTO sources (id, name, url, robots, terms, access, notes, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET name=excluded.name, url=excluded.url, robots=excluded.robots, terms=excluded.terms, access=excluded.access, notes=excluded.notes, checked_at=excluded.checked_at`);
for (const [id, name, url, robots, terms, access] of SOURCES) up.run(id, name, url, robots, terms, access, null, now);
console.log(`sources: ${SOURCES.length} rows`);
db.close();
