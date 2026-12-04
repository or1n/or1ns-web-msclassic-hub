// msclassicfashion.com/en/beauty lists the hair and face styles you can get today: the Mystery coupon lists of the current period (with rates) and the
// Signature coupon lists, each split Male / Female. This reads the page text (tabs expanded) into { kind, gender, name, source, period, rate }.
export function parseBeauty(text) {
  const lines = String(text).split("\n").map((l) => l.trim()).filter(Boolean);
  const out = []; let period = null, source = "mystery", kind = "hair", gender = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const pm = l.match(/^Beauty · Period (\d+)$/); if (pm) { period = Number(pm[1]); source = "mystery"; continue; }
    if (/^Signature Hair \/ Face lists$/.test(l)) { source = "signature"; gender = null; continue; }
    if (l === "Hair" || l === "Face") { gender = null; continue; }                       // the tab buttons
    if (l === "Hair color") { kind = "hair"; gender = null; continue; }               // what the list below is about
    if (l === "Expression" || l === "Eye color") { kind = "face"; gender = null; continue; }
    if (l === "Male" || l === "Female") { gender = l.toLowerCase(); continue; }
    if (/^(Which coupon|Mystery Hair|Signature Hair|Hair Color|Beauty Album|Use hair|Gives a|Choose a|A Mystery|In game)/.test(l)) { gender = null; continue; }
    if (!gender) continue;
    const rate = lines[i + 1] && /^[\d.]+%$/.test(lines[i + 1]) ? Number(lines[i + 1].replace("%", "")) / 100 : null;
    if (/^[\d.]+%$/.test(l) || /^(Black|Brown|Red|Orange|Blonde|Yellow|Green|Blue|Purple|Violet|Dark|Light|White|Gray|Grey|Silver|Pink)$/.test(l)) continue;
    out.push({ kind, gender, name: l, source, period: source === "mystery" ? period : null, rate: rate != null ? Math.round(rate * 10000) / 10000 : null });
  }
  const seen = new Set();                                                  // tabs read twice by "expand all" give the same lists again
  return out.filter((r) => { const k = [r.kind, r.gender, r.name, r.source, r.period].join("|"); if (seen.has(k)) return false; seen.add(k); return true; });
}
