// Capture viewer reads (ROADMAP D8, B6): the bodies the hub refused (data/quarantine) shown as inert text. Everything here returns plain strings;
// the page draws them as escaped text, never as markup, and the text is cleaned first so a hostile capture shows no script, handler or secret.
import { openSync, readSync, closeSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const NAME = /^[\w.-]{1,160}\.json$/;
export const VIEW_MAX = 100 * 1024;

/** Removes what could run or leak from a captured text: script blocks, on* handlers, javascript: links, cookie and authorization values, tokens in query strings and JSON, JWTs. @param {unknown} text */
export function redactCapture(text) {
  return String(text ?? "")
    .replace(/<script\b[\s\S]*?(<\/script\s*>|$)/gi, "[script removed]")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, " [handler removed]")
    .replace(/javascript\s*:/gi, "[js-url removed]:")
    .replace(/(set-cookie|cookie|authorization|proxy-authorization|x-api-key|x-auth-token)(["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\r\n,}]*)/gi, "$1$2[removed]")
    .replace(/([?&;"'](?:access_|refresh_|id_|auth_)?token|api[_-]?key|sessionid|session|password|secret|signature|sig)(["']?\s*[=:]\s*)("[^"&]*"|[^&"'\s,}]*)/gi, "$1$2[removed]")
    .replace(/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}/g, "[jwt removed]");
}

/** The first fields of a quarantine file (path, error, from, at, size come before the body, so only the head is read). @param {string} head */
function peek(head) {
  const get = (k) => { const m = new RegExp(`"${k}":("(?:[^"\\\\]|\\\\.)*"|\\d+)`).exec(head); if (!m) return null; try { return JSON.parse(m[1]); } catch { return null; } };
  return { path: get("path"), error: get("error"), from: get("from"), at: get("at"), size: get("size") };
}

/** Newest first. @param {string} dir @param {number} [limit] */
export function listCaptures(dir, limit = 100) {
  let names = [];
  try { names = readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse().slice(0, Math.max(1, Math.min(200, limit))); } catch { return []; }
  const out = [];
  for (const name of names) {
    let fd = null;
    try {
      fd = openSync(join(dir, name), "r"); const buf = Buffer.alloc(2048), n = readSync(fd, buf, 0, 2048, 0);
      const p = peek(buf.subarray(0, n).toString("utf8"));
      out.push({ name, path: String(p.path ?? "").slice(0, 200), error: redactCapture(p.error ?? "").slice(0, 300), from: String(p.from ?? "").slice(0, 100), at: p.at ?? null, size: Number(p.size) || 0 });
    } catch { /* gone meanwhile */ } finally { if (fd != null) closeSync(fd); }
  }
  return out;
}

/** One capture as cleaned text (at most VIEW_MAX characters). null for a bad or unknown name. @param {string} dir @param {string} name */
export function readCapture(dir, name) {
  if (!NAME.test(String(name))) return null;
  let raw;
  try { if (statSync(join(dir, name)).size > 2 * 1024 * 1024) return null; raw = JSON.parse(readFileSync(join(dir, name), "utf8")); } catch { return null; }
  const body = redactCapture(raw.body_head ?? "");
  return { name, path: String(raw.path ?? "").slice(0, 200), error: redactCapture(raw.error ?? "").slice(0, 500), from: String(raw.from ?? "").slice(0, 100), at: raw.at ?? null, size: Number(raw.size) || 0, text: body.slice(0, VIEW_MAX), truncated: body.length > VIEW_MAX };
}
