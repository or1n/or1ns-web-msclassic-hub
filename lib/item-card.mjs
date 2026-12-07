// Reads a meowdb.com item card (the HTML of one item page) into plain data. Pure string work, no network.
// Source: the item card markup of https://meowdb.com/msclassic/item-db/<id> (e.g. 1083 Green China).
// Only what the card shows is read; every field records its source. Missing fields stay null (never guessed).

const clean = (s) => String(s ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

export function parseItemCard(html, { id = null, url = null, capturedAt = null } = {}) {
  const h = String(html || "").replace(/<!--[\s\S]*?-->/g, "");
  const name = clean((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1]) || null;
  const meta = clean((h.match(/<div class="text-center text-\[11px\][^"]*">([\s\S]*?)<\/div>/) || [])[1]);
  const numMatch = /No\.\s*(\d+)/.exec(meta);
  const kindMatch = /^\s*([^·]+?)\s*·\s*([^·]+?)\s*·/.exec(meta);

  // Label/value pairs: a muted label span followed by a value span.
  const pairs = [];
  const re = /<span class="[^"]*text-maple-muted[^"]*"[^>]*>([\s\S]*?)<\/span>\s*<span class="([^"]*)"[^>]*>([\s\S]*?)<\/span>/g;
  let m;
  while ((m = re.exec(h))) pairs.push({ label: clean(m[1]), value: clean(m[3]), valueClass: m[2] });

  const req = {};
  const stats = {};
  let job = null;
  for (const p of pairs) {
    if (/^REQ LEV$/i.test(p.label)) req.level = toNum(p.value);
    else if (/^REQ\s+(DEX|LUK|STR|INT)$/i.test(p.label)) req[p.label.replace(/^REQ\s+/i, "").toLowerCase()] = toNum(p.value);
    else if (/^JOB$/i.test(p.label)) job = p.value || null;
  }
  // Stat rows: label is short (DEX, W.DEF, Upgrade Slots, NPC Sell-back). Values like "+5", "7", "11,000 mesos".
  const statRe = /<span class="text-xs[^"]*text-maple-muted[^"]*">([\s\S]*?)<\/span><span class="font-mono[^"]*">([\s\S]*?)<\/span>/g;
  while ((m = statRe.exec(h))) {
    const label = clean(m[1]);
    const value = clean(m[2]);
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    stats[key] = { label, value: toNum(value), raw: value };
  }
  // Tags: "Male only", "Tradeable"
  const tags = [...h.matchAll(/<span class="text-\[11px\] px-2[^"]*">([\s\S]*?)<\/span>/g)].map((x) => clean(x[1]));
  const icon = (h.match(/<img src="([^"]+)" alt="[^"]*icon/) || [])[1] || null;

  return {
    format: "msclassic-item-card-v1",
    source: "meowdb.com",
    source_url: url,
    captured_at: capturedAt,
    item_id: id ?? (numMatch ? Number(numMatch[1]) : null),
    name,
    category: kindMatch ? kindMatch[1] : null,
    subtype: kindMatch ? kindMatch[2] : null,
    requirements: { level: req.level ?? null, dex: req.dex ?? null, luk: req.luk ?? null, str: req.str ?? null, int: req.int ?? null, job },
    stats,
    tags,
    icon_url: icon,
    ...parseItemSections(html),
    missing: missingFields({ name, req, job, stats, category: kindMatch ? kindMatch[1] : null, subtype: kindMatch ? kindMatch[2] : null }),
  };
}

function toNum(v) {
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) && String(v).trim() !== "" ? n : null;
}

// What the card did not show. These are the gaps to fill (e.g. the real stat ranges, sales counts).
export function missingFields({ name, req, job, stats, category = null, subtype = null }) {
  // Only what the kind of item really has is expected: an equip has a level, job and upgrade slots; a buff has an effect and a duration; etc and cash items just a name.
  const miss = [];
  if (!name) miss.push("name");
  const kind = String(category || "").toLowerCase();
  if (kind === "equip" || (!kind && (req.level != null || job))) {
    if (req.level == null) miss.push("requirements.level");
    if (!job) miss.push("requirements.job");
    if (!Object.keys(stats).length) miss.push("stats");
    if (!stats.upgrade_slots && !/shield|cape|ring|pendant/i.test(subtype || "")) miss.push("stats.upgrade_slots");
  } else if (kind === "use" && /buff|food|potion/i.test(subtype || "")) {
    if (!stats.duration) miss.push("stats.duration");
    if (!Object.keys(stats).some((k) => !/^(duration|npc_sell_back_per_unit|max_per_stack)$/.test(k))) miss.push("effect");
  }
  return miss;
}

// ---------- the sections under the stats: description, stacking, where to buy, dropped by ----------
// Each entry says where its data comes from and whether it is usable in THIS release (global MapleStory Classic):
//   active: false when meowdb says "Not open in this release" (Orbis, El Nath...), or the price/drop only comes from COT2 (the closed online test) or MSEA.
// Inactive entries are kept in the data so they can be switched on when the area opens.
const bare = (h) => String(h || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<script[\s\S]*?<\/script>/g, "").replace(/ (class|style|data-[a-z-]+|aria-[a-z-]+|loading|title)="[^"]*"/g, "");
const text = (s) => clean(String(s || "").replace(/<\/(div|p|li|h\d|span|a)>/g, "$& ")).replace(/\s+/g, " ").trim();
const section = (h, id) => { const i = h.indexOf(`<section id="${id}"`); if (i < 0) return ""; const j = h.indexOf("</section>", i); return h.slice(i, j < 0 ? undefined : j); };
const all = (s, re) => [...String(s).matchAll(re)];

export function parseItemSections(html) {
  const h = bare(html);
  const out = { description: null, stacking: null, buy: [], drops: [] };
  // description: the paragraph that explains what the item does (before "Stacking & conflicts")
  const stackAt = h.search(/Stacking (&amp;|&) conflicts/);
  const head = stackAt > 0 ? h.slice(0, stackAt) : h;
  const paras = all(head, />([^<>]{20,260})</g).map((m) => text(m[1])).filter((t) => /[.]/.test(t) && /[+0-9]|increase|restore|recover|raise/i.test(t) && !/^(Community|Source|Reference|Launch|COT2)/i.test(t));
  out.description = paras.length ? paras[paras.length - 1] : null;
  if (stackAt > 0) {
    const s = h.slice(stackAt, stackAt + 2500);
    const same = (s.match(/Same slot:\s*([^<]+)</) || [])[1];
    const rule = (s.match(/<p>((?:Consumables|Items|Buffs?)[^<]*)<\/p>/) || [])[1];
    const lines = all(s, />([^<>]{3,80})</g).map((m) => text(m[1])).filter(Boolean);
    out.stacking = { slot: lines.find((l) => /slot/i.test(l) && !/^Same slot/i.test(l)) || null, stat: lines[lines.findIndex((l) => /slot/i.test(l) && !/^Same slot/i.test(l)) + 1] || null, rule: rule ? text(rule) : null, same_slot: same ? same.split(",").map((x) => x.trim()).filter(Boolean) : [] };
  }
  // where to buy: one entry per shop line
  for (const li of all(section(h, "where-to-buy"), /<li>([\s\S]*?)<\/li>/g)) {
    const b = li[1];
    const npc = b.match(/npcs\/(\d+)">([^<]+)<\/a>(?:<span>([^<]*)<\/span>)?/);
    const map = b.match(/maps\/(\d+)">([^<]+)<\/a>(?:<span>\s*·\s*([^<]*)<\/span>)?/);
    const price = b.match(/<div>([\d,]+)<\/div><div>mesos<\/div>(?:<span>([^<]*)<\/span>)?/);
    const notOpen = /Not open in this release/i.test(b);
    const label = price?.[2] ? text(price[2]) : null;
    out.buy.push({ npc_id: npc ? Number(npc[1]) : null, npc: npc ? text(npc[2]) : null, role: npc?.[3] ? text(npc[3]) : null, map_id: map ? map[1] : null, map: map ? text(map[2]) : null, town: map?.[3] ? text(map[3]) : null, price: price ? Number(price[1].replace(/,/g, "")) : null, price_source: label, active: !notOpen && !/COT2/i.test(label || ""), inactive_reason: notOpen ? "not open in this release" : /COT2/i.test(label || "") ? "price only from COT2 (closed online test)" : null });
  }
  // dropped by: community sourced drops, then "Reference drops" (not seen in Classic yet)
  const dropsAt = h.search(/Dropped By/i);
  if (dropsAt > 0) {
    const d = h.slice(dropsAt);
    const refAt = d.search(/Reference drops/i);
    const parse = (chunk, reference) => { for (const m of all(chunk, /monsters\/(\d+)">([^<]+)<\/a>([\s\S]*?)(?=monsters\/\d+">|$)/g)) {
      const t = text(m[3]);
      const lv = (t.match(/Lv\.?\s*(\d+)/) || [])[1];
      const farm = t.match(/Best farmed at\s*(.+?)\s*·\s*(\d+) of (\d+) spawns \((\d+)%\)/);
      const mapId = (m[3].match(/maps\/(\d+)">/) || [])[1];
      const votes = (t.match(/Lv\.?\s*\d+\s+(?:▲\s*)?(-?\d+(?:\.\d+)?)(?=\s|$)/) || [])[1];
      const osm = t.match(/OSMLib\s*([\d.]+)%/), oneIn = t.match(/About 1 in ([\d,.]+)/), closed = (t.match(/([A-Za-z' ]+? · Not in initial launch)/) || [])[1];
      const src = /MSEA/i.test(t) ? "MSEA" : reference ? "reference" : "community";
      out.drops.push({ monster_id: Number(m[1]), monster: text(m[2]), level: lv ? Number(lv) : null, best_map_id: mapId || null, best_map: farm ? farm[1] : null, seen: farm ? Number(farm[2]) : null, spawns: farm ? Number(farm[3]) : null, share: farm ? Number(farm[4]) / 100 : null, votes: votes != null ? Number(votes) : null, osmlib_pct: osm ? Number(osm[1]) : null, one_in: oneIn ? Number(oneIn[1].replace(/,/g, "")) : null, closed_map: closed ? text(closed) : null, source: src, active: !reference && src !== "MSEA", inactive_reason: src === "MSEA" ? "MapleStory SEA only (this is global Classic)" : reference ? "not seen in Classic yet" : null });
    } };
    parse(refAt > 0 ? d.slice(0, refAt) : d, false);
    if (refAt > 0) parse(d.slice(refAt), true);
  }
  return out;
}
