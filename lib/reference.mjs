// Turns every saved page capture (data/research/captures/<site>/<stamp>/) into readable reference data:
// data/reference/<site>/pages/<slug>.json = { url, title, captured_at, headings, text, tables, sources } (newest capture per page wins).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
const dec = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
function toText(html) {
  let h = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/g, "");
  h = h.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_, n, t) => `\n${"#".repeat(Number(n))} ${t.replace(/<[^>]+>/g, "").trim()}\n`);
  h = h.replace(/<\/(tr)>/g, "\n").replace(/<\/(td|th)>/g, " | ").replace(/<(br|\/p|\/div|\/li|\/section|\/ul|\/table)[^>]*>/g, "\n").replace(/<li[^>]*>/g, "\n- ");
  return dec(h.replace(/<[^>]+>/g, "")).split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}
export function buildReference(ROOT) {
const out = [];
for (const site of readdirSync(join(ROOT, "research", "captures"))) {
  const sdir = join(ROOT, "research", "captures", site);
  const pages = new Map();
  for (const stamp of readdirSync(sdir).sort()) {
    const d = join(sdir, stamp);
    if (!existsSync(join(d, "meta.json")) || !existsSync(join(d, "page.html"))) continue;
    let meta; try { meta = JSON.parse(readFileSync(join(d, "meta.json"), "utf8")); } catch { continue; }   // a half-written capture is skipped
    if (!meta.url) continue;
    const key = new URL(meta.url).pathname.replace(/\/$/, "") || "/";
    pages.set(key, { d, meta });                                        // later stamps replace earlier ones
  }
  for (const [key, { d, meta }] of pages) {
    const html = readFileSync(join(d, "page.html"), "utf8");
    const text = existsSync(join(d, "page.txt")) ? readFileSync(join(d, "page.txt"), "utf8") : toText(html);
    let body = toText(html); { const k = body.indexOf("NiaMeowDB /"); if (k > 0) body = body.slice(k); }   // the page's own content starts at its breadcrumb; the site menu before it is dropped
    const headings = [...body.matchAll(/^(#{1,6}) (.+)$/gm)].map((m) => ({ level: m[1].length, text: m[2] }));
    const slug = key.replace(/^\/msclassic\/?/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";
    const src = existsSync(join(d, "sources.json")) ? JSON.parse(readFileSync(join(d, "sources.json"), "utf8")) : [];
    const rec = { url: meta.url, title: meta.title, captured_at: meta.captured_at, capture_dir: d.replace(ROOT, "data"), headings, text: body, visible_text: text, sources: src };
    mkdirSync(join(ROOT, "reference", site, "pages"), { recursive: true });
    writeFileSync(join(ROOT, "reference", site, "pages", slug + ".json"), JSON.stringify(rec, null, 1));
    out.push(`${site}/${slug}: ${body.length} chars, ${headings.length} headings, ${src.length} sources`);
  }
}
return out;
}
