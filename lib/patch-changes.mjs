// Patch notes into dated change rows: what changed, for which skill, item, NPC, quest, mob or map, and whether it is a buff, a nerf, something new,
// something removed, a bug fix or just a change. Read from the saved nexon.com posts (lib/nexon-post.mjs). Every row keeps the line it came from.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const CLASSES = new Set(["warrior", "magician", "bowman", "thief", "pirate", "beginner", "explorer"]);
const key = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const PROPS = /cooldown|storage fees?|fee|respawn time|mp cost|hp cost|cost|damage|distance|duration|range|chance|drop rate|rate|delay|speed|requirement|maximum hp|maximum mp|max hp|max mp|recovery|number of monsters|monsters that can be hit|attack speed|mobility|accuracy|avoidability|defense|exp|stat|price|level/i;
const GROUPS = /** @type {[RegExp, string][]} */ ([[/SKILL/, "skill"], [/QUEST/, "quest"], [/EQUIPMENT|ITEM|SCROLL|CASH/, "item"], [/MAP|MOB|MONSTER/, "map_mob"], [/CRAFT/, "crafting"], [/HOUSING/, "housing"], [/BUG FIX/, "fix"], [/EVENT/, "event"], [/GUILD|PARTY|BOSS|NPC/, "content"], [/GENERAL/, "general"]]);
const domainOf = (section) => (GROUPS.find(([re]) => re.test(section)) || [/./, "general"])[1];

/** name lookup for every kind of entity the hub knows: { map: key -> {kind,id,name}, jobs: Set } (a name two entities of one kind share is not matched) */
export function buildNameIndex({ items = [], skills = [], npcs = [], quests = [], maps = [], mobs = [], jobs = [] }) {
  const map = new Map(), seen = new Set(), ambiguous = new Map();
  const add = (kind, list) => {
    const local = new Map();
    for (const e of list) { const k = key(e.name); if (k.length < 4) continue; local.set(k, local.has(k) ? null : { kind, id: e.id, name: e.name }); }
    for (const [k, v] of local) { if (v && !seen.has(k)) { map.set(k, v); seen.add(k); } else if (!v && !seen.has(k)) ambiguous.set(k, kind); }
  };
  add("npc", npcs); add("quest", quests); add("skill", skills); add("mob", mobs); add("map", maps); add("item", items);
  return { map, ambiguous, jobs: new Set(jobs.map(key)) };
}
const lookup = (index, name) => index.map.get(key(name)) || null;
/** the first known entity named inside a sentence (longest word run wins, 5 words down to 1) */
function scan(index, line) {
  const w = String(line).replace(/[^A-Za-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean);
  for (let n = 5; n >= 1; n--) for (let i = 0; i + n <= w.length; i++) { const e = index.map.get(key(w.slice(i, i + n).join(" "))); if (e && (n > 1 || key(e.name).length >= 6)) return e; }
  return null;
}

const CHANGE = /→|^(increased|decreased|reduced|raised|lowered|improved|added|removed|changed|adjusted|updated|fixed|resolved|modified|extended|shortened|slightly|now |can now|no longer|new\b.*\b(has|have|is|are|was|were)\b|introduced|the .* (has|have) been|\[updated)|\bnow (be |can |gives?|drops?|requires?|costs?|hits?|applies|appears?|available|sells?)|\b(has|have) been (changed|adjusted|updated|added|removed|reduced|increased|decreased)/i;
const START = /^(increased|decreased|reduced|raised|lowered|improved|added|removed|changed|adjusted|updated|fixed|resolved|modified|extended|shortened|slightly|introduced|new\b.*\b(has|have|is|are)\b|the .* (has|have) been)/i;
const nums = (s) => (String(s).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
const sum = (a) => a.reduce((x, y) => x + y, 0);
const JOBS2 = new Set(["swordsman", "fighter", "page", "spearman", "magician", "cleric", "wizard", "archer", "hunter", "crossbowman", "rogue", "assassin", "bandit", "brawler", "gunslinger", "pirate", "thief", "warrior", "bowman", "beginner"]);
const LOWER_RE = /cooldown|cost|consumption|delay|requirement|required|recharge|casting time|mp use|time between|fees?\b|respawn|damage taken|damage received|price/i;

/** One change line to { type, direction, property, from, to }. ctx = the "following ..." sentence a list line sits under (decides cost-like versus power-like) */
export function classify(line, section = "", ctx = "") {
  const text = String(line).replace(/^\[updated[^\]]*\]\s*/i, "");
  const whole = text.split(/[.!]\s/)[0] + " " + ctx;
  let prop = (text.match(PROPS) || [null])[0];
  if (/hunting efficiency/i.test(text)) prop = "hunting efficiency";
  else if (/\bcan drop\b|drop(s|ped)? from/i.test(text)) prop = "drop rate";
  else if (/basic attack|attack power/i.test(text)) prop = "damage";
  else if (/knockback/i.test(text)) prop = "knockback";
  else if (/critical/i.test(text) && /chance|rate/i.test(text)) prop = "chance";
  else if (!prop && ctx) prop = (ctx.match(PROPS) || [null])[0];
  let dir = null, from = null, to = null;
  const ar = text.split("→");
  if (ar.length === 2) {
    const lf = ar[0].search(/\bfrom\b/i) >= 0 ? ar[0].slice(ar[0].search(/\bfrom\b/i) + 4) : ar[0].slice(ar[0].lastIndexOf(":") + 1);
    const ln = nums(lf), rn = nums(ar[1].split(/[.;]/)[0]);
    from = ln.length ? ln[0] : null; to = rn.length ? rn[0] : null;
    if (ln.length && rn.length && sum(ln) !== sum(rn)) dir = sum(rn) > sum(ln) ? "up" : "down";
  }
  if (!dir && /\bto (increase|improve|raise)\b/i.test(text)) dir = "up"; else if (!dir && /\bto (reduce|decrease|lower)\b/i.test(text)) dir = "down";
  if (!dir) { if (/^(increased|raised|extended|improved|boosted)|\bincreased\b/i.test(text)) dir = "up"; else if (/^(decreased|reduced|lowered|shortened|slightly reduced)|\b(reduced|decreased|lowered)\b/i.test(text)) dir = "down"; }
  let type = "change";
  if (/^(resolved|fixed)|bug fix/i.test(text)) type = "fix";
  else if (/^added .*cooldown|^added a .*(limit|delay)/i.test(text)) type = "nerf";
  else if (/no longer (requires?|costs?|consumes?|needs?)|no longer (have|has) to/i.test(text)) type = "buff";
  else if (/can no longer|no longer (can|be able|drops?|gives?|works?|applies|available)|^removed|\bwas removed|\bwere removed|deleted/i.test(text)) type = /^removed|\bwas removed|\bwere removed|deleted/i.test(text) ? "removed" : "nerf";
  else if (/no longer/i.test(text)) type = "nerf";
  else if (/\b(has|have) been added\b/i.test(text) && !dir) type = "new";
  else if (/can now be (obtained|purchased|acquired|crafted|bought)|now available|^(added|new\b|introduced)/i.test(text)) type = "new";
  else if (/now requires?|now costs?/i.test(text)) type = "nerf";
  else if (dir) type = (dir === "up") !== LOWER_RE.test(whole) ? "buff" : "nerf";
  else if (/can now|can be (used|played|equipped)|now (be )?(use|hit|drop|give|apply|play)/i.test(text)) type = "buff";
  return { type, direction: dir, property: prop && prop.toLowerCase(), from, to };
}

const isCaps = (l) => /^[A-Z0-9][A-Z0-9 '’&.,:!/()\[\]<>-]{2,}$/.test(l) && !/[a-z]/.test(l);
const SUBSECTION = /^(general )?(\w+ )*(changes|bug fixes|updates|fixes)$/i;
const NOISE = /^(update|classic|back to top|table of contents|[a-z]{3} \d{1,2}, \d{4})$/i;

/** The change rows of one post's text. A "Preview" post only announces, so it gives none. */
export function parseChanges(post, index) {
  if (/preview/i.test(String(post.name)) && !/patch notes|hotfix/i.test(String(post.name))) return [];
  const rows = []; let section = "", sub = "", subject = null, job = null, comment = false, ctx = null, kids = 0, seen = new Set();
  const lines = String(post.text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const ti = lines.findIndex((l) => /^table of contents$/i.test(l));
  let live = ti < 0;   // the contents list repeats every heading in title case: nothing counts until the first real heading after it
  const push = (r) => { const k = [r.section, r.job, r.subject, r.text].join("|"); if (seen.has(k)) return false; seen.add(k); rows.push(r); return true; };
  const domain = () => /bug fix/i.test(sub) ? "fix" : /map/i.test(sub) ? "map_mob" : /mob/i.test(sub) ? "map_mob" : /BUG FIX/.test(section) ? "general" : domainOf(section);
  const entityOf = (label, text) => {
    const ent = (label && lookup(index, label)) || (subject && lookup(index, subject)) || scan(index, text);
    if (ent) return ent;
    const amb = (subject && index.ambiguous && index.ambiguous.get(key(subject))) || null;
    return amb ? { kind: amb, id: null, name: subject } : null;
  };
  const row = (l, c, ent) => ({ post_id: post.id, date: String(post.live_date).slice(0, 10), post: post.name, url: post.url, section, domain: domain(), job, subject: subject || null,
    entity_kind: ent ? ent.kind : null, entity_id: ent ? ent.id : null, entity: ent ? ent.name : null, ...c, text: l.slice(0, 400) });
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (NOISE.test(l)) continue;
    if (isCaps(l)) {
      if (i <= ti) continue;
      live = true; ctx = null; comment = false;
      if (CLASSES.has(key(l)) || index.jobs.has(key(l))) { job = l[0] + l.slice(1).toLowerCase(); subject = null; continue; }   // WARRIOR, MAGICIAN...: a part of the section, not a new one
      if (/PATCH NOTES|^\[UPDATED/.test(l) && !section) continue;
      section = l; sub = ""; subject = null; job = null; continue;
    }
    if (!live) continue;
    if (/^\[developer team comment\]/i.test(l)) { comment = true; continue; }
    if (comment) { if (START.test(l) || (l.length <= 48 && !/[.:!?]$/.test(l))) comment = false; else continue; }   // the developers' reasoning is not a change
    const isChange = CHANGE.test(l) && !(l.length <= 48 && !/[.:!?]$/.test(l) && !/→/.test(l) && !START.test(l));
    if (ctx && SUBSECTION.test(l)) ctx = null;
    if (ctx && !START.test(l) && (isChange || (l.length <= 90 && !/\.$/.test(l)) || /^[A-Z][\w' ]+: /.test(l))) {
      // a line of a "the following ..." list: it takes the type of the sentence above it
      if (/:\s*\d[\d,]*\s*\w*$/.test(l) && !/→/.test(l)) continue;   // a side note such as "Maximum discounted fee: 40 mesos"
      const label = l.includes(":") ? l.slice(0, l.indexOf(":")) : l.replace(/\s*[-–]\s.*$/, "");
      const c = /→/.test(l) ? classify(l, section, ctx.text) : { ...ctx.c, from: null, to: null };
      const ent = lookup(index, label) || lookup(index, l) || scan(index, l);
      if (!kids && ctx.row) { const at = rows.indexOf(ctx.row); if (at >= 0) rows.splice(at, 1); }
      kids++; push(row(l, c, ent)); continue;
    }
    ctx = null;
    if (!isChange) {
      if (JOBS2.has(key(l).split(" ")[0]) && l.length <= 40 && !/[.:!?]$/.test(l) || index.jobs.has(key(l))) { job = l; subject = null; continue; }
      if (SUBSECTION.test(l)) { sub = l; subject = null; continue; }
      if (l.length <= 48 && !/[.:!?]$/.test(l) && !/:\s*\d/.test(l)) { subject = l; continue; }
      continue;
    }
    const c = classify(l, section);
    const label = /→/.test(l) && l.includes(":") ? l.slice(0, l.indexOf(":")).replace(/\s*\(.*$/, "") : null;
    const r = row(l, c, entityOf(label, l));
    if (!push(r)) continue;
    if (/:$|\bthe following\b/i.test(l)) { ctx = { text: l, c, row: r }; kids = 0; subject = null; }
  }
  return rows;
}

/** Counts of change rows: { total, types: {buff: n, ...}, domains: {skill: n, ...} } */
export function summarize(rows) {
  const types = {}, domains = {};
  for (const r of rows) { types[r.type] = (types[r.type] || 0) + 1; domains[r.domain] = (domains[r.domain] || 0) + 1; }
  return { total: rows.length, types, domains };
}

const isPatchPost = (p) => p.kind === "news" && (p.category === "update" || /patch notes|hotfix|balance/i.test(p.name)) && !/preview/i.test(p.name);
let CACHE = { sig: "", rows: [] };
/** All change rows of every saved patch-note post, newest first. Rebuilt only when the saved posts change. */
export function allChanges(DATA, index) {
  const dir = join(DATA, "nexon", "posts"); if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.startsWith("news-")), sig = files.length + ":" + files.map((f) => f).join(",").length + ":" + (index.map.size);
  if (CACHE.sig === sig && CACHE.rows.length) return CACHE.rows;
  const rows = [];
  for (const f of files) { try { const p = JSON.parse(readFileSync(join(dir, f), "utf8")); if (isPatchPost(p)) rows.push(...parseChanges(p, index)); } catch { /* skip */ } }
  rows.sort((a, b) => b.date.localeCompare(a.date));
  CACHE = { sig, rows }; return rows;
}
/** The rows that pass the /api/nexon/changes filters. get(name) is the query value or null; since and until are inclusive yyyy-mm-dd dates. */
export function filterChanges(rows, get) {
  const type = get("type"), kind = get("kind"), domain = get("domain"), since = get("since"), until = get("until"), id = get("entity_id"), text = (get("q") || "").toLowerCase();
  return rows.filter((r) => (!type || r.type === type) && (!kind || r.entity_kind === kind) && (!domain || r.domain === domain) && (!since || r.date >= since) && (!until || r.date <= until)
    && (!id || String(r.entity_id) === id) && (!text || r.text.toLowerCase().includes(text) || (r.entity || "").toLowerCase().includes(text) || (r.subject || "").toLowerCase().includes(text)));
}
export const PATCH_FIELDS =["post_id", "date", "post", "url", "domain", "job", "subject", "entity_kind", "entity_id", "entity", "type", "direction", "property", "from", "to", "text"];
