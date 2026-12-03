// Reads a meowdb.com item card (the HTML of one item page) into plain data. Pure string work, no network.
// Source: the item card markup of https://meowdb.com/msclassic/item-db/<id> (e.g. 1083 Green China).
// Only what the card shows is read; every field records its source. Missing fields stay null (never guessed).

const clean = (s) => String(s ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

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
    missing: missingFields({ name, req, job, stats }),
  };
}

function toNum(v) {
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) && String(v).trim() !== "" ? n : null;
}

// What the card did not show. These are the gaps to fill (e.g. the real stat ranges, sales counts).
export function missingFields({ name, req, job, stats }) {
  const miss = [];
  if (!name) miss.push("name");
  if (req.level == null) miss.push("requirements.level");
  if (!job) miss.push("requirements.job");
  if (!Object.keys(stats).length) miss.push("stats");
  if (!stats.upgrade_slots) miss.push("stats.upgrade_slots");
  return miss;
}
