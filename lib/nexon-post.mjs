// Posts of nexon.com/maplestory, read from its public CMS feed by the extension (only the post itself, never the page around it):
// news posts (`news/<id>`: cash shop updates, patch notes) and general posts (`general-posts/<id>`: crate rates, dyeable item lists).
// Each is kept as a small file in data/nexon/posts/ and also written as the readable page the crate parsers (crate-index.mjs) read.
import { mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " ", apos: "'" };
const dec = (s) => s.replace(/&(amp|lt|gt|quot|#39|nbsp|apos);/g, (_, k) => ENT[k]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

/** Post HTML to the same line layout the page's visible text had: blocks on their own lines, table cells split by a tab, headings in capitals. Nothing is executed. */
export function htmlToText(html) {
  let h = String(html).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|svg|noscript|iframe)[\s\S]*?<\/\1>/gi, "");
  h = h.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, t) => "\n" + dec(t.replace(/<[^>]+>/g, "")).trim().toUpperCase() + "\n");
  h = h.replace(/<\/t[dh]>/gi, "\t").replace(/<\/tr>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|ul|ol|table|section)>/gi, "\n");
  return dec(h.replace(/<[^>]+>/g, "")).split("\n").map((l) => l.replace(/[ \u00a0]+/g, " ").replace(/ ?\t ?/g, "\t").replace(/\t+$/, "").trim()).filter((l, i, a) => l || (a[i - 1] !== "" && i)).join("\n").trim();
}

const POSTED = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** The text the crate parsers expect: "SALE / CLASSIC / <posted date> / <TITLE>" or "GENERAL POST / <TITLE>", then the post. */
export function pageText(p) {
  const title = String(p.name || "").toUpperCase(), body = htmlToText(p.body || "");
  return p.kind === "general-post" ? `GENERAL POST\n${title}\n\n${body}\n` : `${String(p.category || "news").toUpperCase()}\nCLASSIC\n${POSTED(p.live_date)}\n${title}\n\n${body}\n`;
}

const slug = (p) => (p.kind === "general-post" ? `maplestory-general-post-${p.id}` : `maplestory-news-${p.category}-${p.id}-${String(p.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`).slice(0, 120);
export const postUrl = (p) => p.kind === "general-post" ? `https://www.nexon.com/maplestory/general-post/${p.id}` : `https://www.nexon.com/maplestory/news/${p.category}/${p.id}/${String(p.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

/** Keeps one post. Returns { changed } so the caller rebuilds crates only when the text really changed (rate posts are edited in place). */
export function savePost(DATA, p) {
  const dir = join(DATA, "nexon", "posts"), ref = join(DATA, "reference", "www.nexon.com", "pages");
  mkdirSync(dir, { recursive: true }); mkdirSync(ref, { recursive: true });
  const text = pageText(p), file = join(dir, `${p.kind}-${p.id}.json`);
  let before = null; try { before = JSON.parse(readFileSync(file, "utf8")); } catch { /* new */ }
  const rec = { id: p.id, kind: p.kind, category: p.category, name: p.name, live_date: p.live_date, summary: p.summary || null, url: postUrl(p), text, saved_at: new Date().toISOString() };
  if (before && before.text === text && before.name === p.name) return { changed: false, ...rec };
  writeFileSync(file, JSON.stringify(rec));
  // the readable page the crate pass reads (same shape the whole-page captures had, with only the post in it)
  writeFileSync(join(ref, slug(p) + ".json"), JSON.stringify({ url: rec.url, title: p.name, captured_at: rec.saved_at, headings: [], text, visible_text: text, sources: [] }));
  return { changed: true, ...rec };
}

/** The list of saved posts (declared fields only), newest first; `kind` and `q` narrow it. */
export function listPosts(DATA, { kind = null, q = null, limit = 50 } = {}) {
  const dir = join(DATA, "nexon", "posts"); if (!existsSync(dir)) return [];
  const rows = [];
  for (const f of readdirSync(dir)) { try { const j = JSON.parse(readFileSync(join(dir, f), "utf8")); if ((!kind || j.kind === kind) && (!q || j.name.toLowerCase().includes(String(q).toLowerCase()))) rows.push({ id: j.id, kind: j.kind, category: j.category, name: j.name, live_date: j.live_date, summary: j.summary, url: j.url }); } catch { /* skip */ } }
  return rows.sort((a, b) => String(b.live_date).localeCompare(String(a.live_date))).slice(0, Math.min(Math.max(Number(limit) || 50, 1), 200));
}
export function getPost(DATA, kind, id) { try { return JSON.parse(readFileSync(join(DATA, "nexon", "posts", `${kind === "general-post" ? "general-post" : "news"}-${Number(id)}.json`), "utf8")); } catch { return null; } }

/** The item names of the "Dyeable Items" general post: every line under "ITEMS DYEABLE WITH PALETTES". */
export function parseDyeable(text) {
  const lines = String(text).split("\n").map((l) => l.trim()), at = lines.findIndex((l) => /^ITEMS DYEABLE WITH PALETTES/i.test(l));
  if (at < 0) return [];
  return [...new Set(lines.slice(at + 1).filter((l) => l && l.length <= 80 && !/[.:]$/.test(l)))];
}
