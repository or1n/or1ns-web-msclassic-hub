// Reads maintenance and patch posts saved from nexon.com/maplestory (data/nexon/posts/news-<id>.json) into plain records.
// Pure functions: the post text goes in, a record comes out. Nothing is guessed: a time that cannot be read stays null and the raw text is kept next to it.
// Nexon writes the start in one zone ("at 5:00 AM PST") and lists the same hours in other zones ("PST (UTC -8): 5:00 AM - 10:00 AM");
// the zone's offset is taken from that list when it is there, else from a small table of the zones Nexon uses.

const ZONES = { PST: -8, PDT: -7, EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, CET: 1, CEST: 2, AEDT: 11, AEST: 10, UTC: 0, GMT: 0 };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthNo = (s) => MONTHS.findIndex((m) => m.startsWith(String(s).toLowerCase().slice(0, 3)));
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** Offset in hours for a zone name: the post's own "PST (UTC -8)" line first, then the table. Null when unknown. */
export function zoneOffset(text, zone) {
  const z = String(zone || "").toUpperCase();
  const m = new RegExp(`\\b${z}\\s*\\(UTC\\s*([+-]\\d{1,2})(?::(\\d{2}))?\\)`).exec(text);
  if (m) return Number(m[1]) + (m[2] ? Math.sign(Number(m[1])) * Number(m[2]) / 60 : 0);
  return z in ZONES ? ZONES[z] : null;
}

/** Local wall-clock time in a zone to a UTC time stamp (ms). */
function toUtc(y, mo, d, h12, min, ap, offset) {
  if (offset == null || mo < 0) return null;
  const h = (h12 % 12) + (/^p/i.test(ap) ? 12 : 0);
  return Date.UTC(y, mo, d, h, min) - offset * 3600000;
}

const START = /(?:start(?:ing)?|begin(?:ning)?)\s+on\s+(?:[A-Za-z]+\s*,\s*)?([A-Za-z]+)\s+(\d{1,2})\s*,\s*(\d{4})\s+at\s+(\d{1,2}):(\d{2})\s*([AP]M)\s+([A-Z]{2,4})/i;
const END = /conclud\w*\s+(?:around|at|by)\s+(\d{1,2}):(\d{2})\s*([AP]M)\s+([A-Z]{2,4})/i;
const DONE = /\[Updated\s+([A-Za-z]+\s+\d{1,2}|\d{1,2}\/\d{1,2})(?:\/\d{2,4})?\s+at\s+(\d{1,2}):(\d{2})\s*([AP]M)\s+([A-Z]{2,4})\]\s*([^\n]*)/i;

/** @param {{ id:number|string, name:string, category?:string, live_date?:string, text?:string }} post  a saved news post  @returns {object|null} null when it is not a maintenance post */
export function parseMaintenance(post) {
  const title = String(post?.name || ""), text = String(post?.text || "");
  const isMaint = post?.category === "maintenance" || /maintenance|minor patch|game update|grand launch/i.test(title) && /MAINTENANCE/.test(text.slice(0, 80));
  if (!isMaint) return null;
  const unscheduled = /unscheduled/i.test(title);
  const rec = {
    post_id: Number(post.id), title: title.replace(/\s+/g, " ").trim(),
    kind: unscheduled ? "unscheduled" : "scheduled", emergency: /emergency/i.test(title),
    scope: /not affect your access to log in/i.test(text) || /cash shop maintenance/i.test(title) ? "cash-shop" : "game",
    version: null, start_text: null, end_text: null, start: null, end: null, duration_hours: null,
    completed: /^\s*\[completed\]/i.test(title) || /maintenance has been completed|has been completed/i.test(text.slice(0, 600)),
    actual_end: null, actual_end_text: null, actual_end_zone_doubt: false, compensation_hours: null, compensation_text: null, reason: null, times_text: null, posted: post.live_date || null,
  };
  const v = /updated to v\.?\s?(\d+\.\d+(?:\.\d+)?)/i.exec(text); if (v) rec.version = v[1];
  const s = START.exec(text);
  let startMs = null, startOff = null;
  if (s) {
    rec.start_text = s[0];
    startOff = zoneOffset(text, s[7]);
    startMs = toUtc(Number(s[3]), monthNo(s[1]), Number(s[2]), Number(s[4]), Number(s[5]), s[6], startOff);
    rec.start = iso(startMs);
    const tail = text.slice(s.index + s[0].length), e = END.exec(tail);
    if (e) {
      rec.end_text = e[0];
      const off = zoneOffset(text, e[4]);
      let endMs = toUtc(Number(s[3]), monthNo(s[1]), Number(s[2]), Number(e[1]), Number(e[2]), e[3], off);
      if (endMs != null && startMs != null && endMs <= startMs) endMs += 86400000;   // concludes after midnight
      rec.end = iso(endMs);
    }
    const dur = /approximately\s+(\d+(?:\.\d+)?)\s+hours?/i.exec(tail); if (dur) rec.duration_hours = Number(dur[1]);
    if (rec.end == null && startMs != null && rec.duration_hours != null) { /* the end text is missing: the stated length is the only other fact; keep it as a derived end */ rec.end = iso(startMs + rec.duration_hours * 3600000); rec.end_text = rec.end_text || `approximately ${rec.duration_hours} hours`; }
  }
  const tm = /^\s*([A-Z]{2,4}\s*\(UTC\s*[+-]\d+(?::\d{2})?\)\s*:\s*[^\n]+)$/m.exec(text); if (tm) rec.times_text = tm[1].trim();
  const d = DONE.exec(text.slice(0, 900));
  if (d && /completed/i.test(d[6])) {
    rec.actual_end_text = d[0].trim().slice(0, 300);
    const year = startMs != null ? new Date(startMs).getUTCFullYear() : null;
    let mo = -1, day = 0;
    if (d[1].includes("/")) { const [a, b] = d[1].split("/").map(Number); mo = a - 1; day = b; } else { const [a, b] = d[1].split(/\s+/); mo = monthNo(a); day = Number(b); }
    const zn = d[5].toUpperCase(), dst = mo >= 2 && mo <= 10;   // US summer time runs about March to early November
    rec.actual_end_zone_doubt = (/DT$/.test(zn) && !dst) || (/ST$/.test(zn) && /^(P|E|C|M)/.test(zn) && mo >= 3 && mo <= 9);   // the label disagrees with the date: kept as written, flagged
    if (year != null) rec.actual_end = iso(toUtc(year, mo, day, Number(d[2]), Number(d[3]), d[4], zoneOffset(text, d[5])));
  }
  const c = /extended Cash Shop items[^.]*?for\s+(\d+(?:\.\d+)?)\s+hours?/i.exec(text.slice(0, 900));
  if (c) { rec.compensation_hours = Number(c[1]); rec.compensation_text = c[0]; }
  if (unscheduled) {
    const r = /(We are experiencing [^.\n]+\.|Due to [^.\n]+\.|[^.\n]*unexpected issue[^.\n]*\.)/i.exec(text.replace(/\[Updated[^\]]*\][^\n]*\n/i, ""));
    if (r) rec.reason = r[1].trim().slice(0, 300);
  }
  return rec;
}

/** @param {{ id:number|string, name:string, category?:string, live_date?:string, text?:string }} post  @returns {object|null} a patch-notes post of an update (not the preview) */
export function parsePatchNotes(post) {
  const title = String(post?.name || ""), text = String(post?.text || "");
  if (post?.category !== "update" || !/patch notes/i.test(title)) return null;
  const v = /\bv\.?\s?(\d+\.\d+(?:\.\d+)?)\s+update/i.exec(text);
  const when = /update is coming (?:soon )?on ([^.\n]+)\./i.exec(text);
  return { post_id: Number(post.id), title: title.replace(/\s+/g, " ").trim(), version: v ? v[1] : null, announced_for_text: when ? when[1].trim() : null, posted: post.live_date || null };
}

/** True when a stated version "3.0" and a deployed "3.0.0" are the same update. */
export const sameUpdate = (a, b) => !!a && !!b && (a === b || a.startsWith(b + ".") || b.startsWith(a + "."));
