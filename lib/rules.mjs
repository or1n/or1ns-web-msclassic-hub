// Per-stat price rules, evaluated on the latest 24-hour scans in data/cozy-markets.
// A rule: { id, label, item_ids? | category?, stat, compare: "at_least" | "above_average_by",
//           value, max_price_share_of_usual, enabled }.
// "above_average_by" means the listing's stat is at least (median of that item's listings + value).
// A listing that does not show the stat is never matched (no guessing).
export function median(nums) {
  const s = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// A listing's value of one stat: from its stats map (new scans) or its top-level field (W.Att, slots).
export function statOf(listing, stat) {
  if (listing && listing.stats && Number.isFinite(listing.stats[stat])) return listing.stats[stat];
  if (listing && Number.isFinite(listing[stat])) return listing[stat];
  return null;
}

export function evaluateRules(rules, scans, catalog, now = Date.now()) {
  const alerts = [];
  const gaps = [];
  for (const rule of rules.filter((r) => r.enabled !== false)) {
    for (const scan of scans) {
      const id = Number(scan.item_id);
      const cat = catalog.find((c) => Number(c.id) === id) || {};
      if (rule.item_ids && !rule.item_ids.includes(id)) continue;
      if (rule.category && cat.category !== rule.category) continue;
      const rec = scan.record || {};
      const listings = (rec.item && rec.item.listings) || [];
      const ageMin = Math.floor((now - Date.parse(rec.captured_at || 0)) / 60000);
      const values = listings.map((l) => statOf(l, rule.stat));
      if (!values.some((v) => v !== null)) {
        gaps.push({ rule: rule.id, item_id: id, item: rec.item?.item_name || cat.name, missing: `stat "${rule.stat}" is not in the scan (re-scan with the newer extension)` });
        continue;
      }
      const med = median(values);
      const usual = cat.usual ?? null;
      for (const l of listings) {
        const v = statOf(l, rule.stat);
        if (v === null) continue;
        const ok = rule.compare === "above_average_by" ? v >= med + rule.value : v >= rule.value;
        if (!ok) continue;
        if (usual && rule.max_price_share_of_usual && l.price > usual * rule.max_price_share_of_usual) continue;
        if (ageMin > 60) continue; // the rule is about what is listed in the last hour
        alerts.push({ rule: rule.id, label: rule.label, item_id: id, item: rec.item?.item_name || cat.name, price: l.price, stat: rule.stat, stat_value: v, median: med, usual, share_of_usual: usual ? Math.round((l.price / usual) * 100) / 100 : null, scan_age_min: ageMin, captured_at: rec.captured_at });
      }
    }
  }
  return { alerts: alerts.sort((a, b) => (a.share_of_usual ?? 9) - (b.share_of_usual ?? 9)), gaps };
}

// What is missing for each catalogue item, so you know what to scan or read next.
export function dataGaps(catalog, scans, cards) {
  const scanById = new Map(scans.map((s) => [Number(s.item_id), s]));
  return catalog.map((c) => {
    const scan = scanById.get(Number(c.id));
    const listings = scan ? (scan.record.item.listings || []) : [];
    const card = cards.get(Number(c.id));
    const missing = [];
    if (!c.name || /^item \d+$/i.test(c.name)) missing.push("name");
    if (!c.category || c.category === "Other") missing.push("category");
    if (c.usual == null) missing.push("usual price (scan all pages, or the item page 'FM usual')");
    if (!scan) missing.push("24 h scan");
    if (scan && !listings.some((l) => l.stats && Object.keys(l.stats).length > 2)) missing.push("listing stats beyond W.Att and slots (scan with the newer extension)");
    if (!card) missing.push("meowdb item card (open the card and press Read item card)");
    return { item_id: c.id, name: c.name, missing };
  }).filter((r) => r.missing.length);
}
