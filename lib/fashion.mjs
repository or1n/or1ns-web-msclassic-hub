// msclassicfashion.com keeps its game data in static script files: every cosmetic item (id, name, slot, gender) in one bundle, and every
// Mystery crate and beauty period (dates, offers, rewards with rates, hair and face pools with ids) in others. This reads those files as TEXT
// (never runs them) into plain data:
//   items:   [{ id, name, slot, gender, dyeable }]
//   crates:  [{ id, opensOn, closesAt, period, offers, rewards: [{ name, rate, resourceId }], rateSource, source }]
//   beauty:  [{ period, kind: "mystery"|"signature", opensOn, closesAt, pools: { maleHair: [{ name, resourceId }], ... } }]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/** A tiny reader for the JavaScript object literals the site uses: objects, arrays, strings (quotes or backticks), numbers, true/false/null. Throws on anything else. */
export function readLiteral(text, at) {
  let i = at;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const str = () => {
    const q = text[i++]; let out = "";
    while (i < text.length && text[i] !== q) { if (text[i] === "\\") { const c = text[++i]; out += c === "n" ? "\n" : c === "u" ? String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16)) : c; if (c === "u") i += 4; } else { if (q === "`" && text[i] === "$" && text[i + 1] === "{") throw new Error("template"); out += text[i]; } i++; }
    i++; return out;
  };
  const value = () => {
    ws(); const c = text[i];
    if (c === "{") { i++; const o = {}; ws(); while (text[i] !== "}") { ws(); let k; if (text[i] === '"' || text[i] === "'" || text[i] === "`") k = str(); else { const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(i, i + 80)); if (!m) throw new Error("key"); k = m[0]; i += k.length; } ws(); if (text[i] !== ":") throw new Error("colon"); i++; o[k] = value(); ws(); if (text[i] === ",") i++; ws(); } i++; return o; }
    if (c === "[") { i++; const a = []; ws(); while (text[i] !== "]") { a.push(value()); ws(); if (text[i] === ",") i++; ws(); } i++; return a; }
    if (c === '"' || c === "'" || c === "`") return str();
    if (c === "!" && (text[i + 1] === "0" || text[i + 1] === "1")) { const v = text[i + 1] === "0"; i += 2; return v; }
    const m = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(text.slice(i, i + 40));
    if (m) { i += m[0].length; return Number(m[0]); }
    for (const [w, v] of /** @type {Array<[string, boolean | null]>} */ ([["true", true], ["false", false], ["null", null]])) if (text.startsWith(w, i)) { i += w.length; return v; }
    throw new Error("unsupported at " + i);
  };
  const v = value(); return { value: v, end: i };
}

const OBJ_AFTER = (text, re) => { const out = []; for (const m of text.matchAll(re)) { const start = m.index + m[0].length - 1; try { const r = readLiteral(text, start); out.push(r.value); } catch { /* not a plain literal */ } } return out; };

export function parseFashionText(text) {
  const out = { items: [], crates: [], beauty: [] };
  // all cosmetic items: {"id":..,"name":..,"slot":..,"gender":..}
  if (/"slot":"face"/.test(text)) {
    for (const m of text.matchAll(/\{"id":\d+,"name":"(?:[^"\\]|\\.)*"(?:,"[a-zA-Z]+":(?:"(?:[^"\\]|\\.)*"|[^,}]+))*\}/g)) { try { out.items.push(JSON.parse(m[0])); } catch { /* skip */ } }
  }
  // crates: an object with opensOn + rewards
  for (const o of OBJ_AFTER(text, /(?:crate:|\{id:`[a-z0-9-]+`,source:`[^`]*`,opensOn)\{?/g)) { /* handled below */ void o; }
  for (const m of text.matchAll(/\{id:`([a-z0-9-]+)`,/g)) {
    try { const r = readLiteral(text, m.index); const o = r.value; if (o && Array.isArray(o.rewards) && o.opensOn) out.crates.push(o); } catch { /* not a crate */ }
  }
  for (const m of text.matchAll(/crate:\{/g)) { try { const o = readLiteral(text, m.index + 6).value; if (o && Array.isArray(o.rewards) && o.opensOn) out.crates.push(o); } catch { /* skip */ } }
  // beauty periods: an object with pools + period
  for (const m of text.matchAll(/beauty:\{/g)) { try { const o = readLiteral(text, m.index + 7).value; if (o && o.pools) out.beauty.push({ kind: "mystery", ...o }); } catch { /* skip */ } }
  // objects that carry hair and face pools without being a numbered Mystery period are the Signature lists
  for (const m of text.matchAll(/pools:\{maleHair:/g)) {
    const back = text.lastIndexOf("{source:`", m.index);
    if (back < 0 || m.index - back > 400) continue;
    try { const o = readLiteral(text, back).value; if (o && o.pools && !out.beauty.some((b) => b.pools === o.pools) && !(o.period != null)) out.beauty.push({ kind: "signature", ...o }); } catch { /* skip */ }
  }
  return out;
}

/** The hair and face styles you can get, from the beauty periods and the Signature lists (with ids), plus the starter styles of a new character. */
export function buildLooksCatalog(DATA) {
  const rel = JSON.parse(readFileSync(join(DATA, "reference", "fashion-releases.json"), "utf8"));
  const rows = []; const seen = new Set();
  const add = (id, name, tag, kind, gender) => { if (id == null || seen.has(id + tag)) return; seen.add(id + tag); rows.push({ id: Number(id), name, tag, kind, gender }); };
  const old = existsSync(join(DATA, "reference", "looks-catalog.json")) ? JSON.parse(readFileSync(join(DATA, "reference", "looks-catalog.json"), "utf8")) : { rows: [] };
  for (const r of old.rows || []) if (Array.isArray(r) && r[2] === "Starter") { const id = Number(r[0]); add(id, r[1], "Starter", id >= 30000 ? "hair" : "face", id >= 30000 ? (id < 31000 ? "male" : "female") : id < 21000 ? "male" : "female"); }
  for (const r of old.rows || []) if (!Array.isArray(r) && r.tag === "Starter") add(r.id, r.name, "Starter", r.kind, r.gender);
  for (const b of rel.beauty) {
    const tag = b.kind === "signature" ? "Signature" : "Period " + b.period;
    for (const [k, list] of Object.entries(b.pools)) { const kind = /Hair/.test(k) ? "hair" : "face", gender = /^male/.test(k) ? "male" : "female"; for (const x of list) add(x.id, x.name, tag, kind, gender); }
  }
  writeFileSync(join(DATA, "reference", "looks-catalog.json"), JSON.stringify({ updated_at: new Date().toISOString(), source: "https://msclassicfashion.com/en/beauty and /en/discoveries", rows }));
  return rows.length;
}
