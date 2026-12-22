// "What was read" records (Overlay spec D1): plain objects the page draws on the overlay preview, for HP, MP, EXP, level, map name and buffs.
// A record: { kind, rect, frame, value, text, confidence, at, ageMs }
//   rect:  { x, y, w, h } in pixels of the shared window picture at the game's size (the picture capture.full() returns); null if unknown
//   frame: { w, h } size of that picture, so a page can scale the rect to any preview (rect.x / frame.w ...)
//   value: the parsed value (HP/MP { cur, max }, EXP { cur, pct }, level number, map { id, name, street }, buff { name, up, secs })
//   confidence 0..1 (null when the reader gives none), at: epoch ms of the read, ageMs: now - at (null when never read)
export const KINDS = ["hp", "mp", "exp", "level", "map", "buff"];

/** Builds one record; a rect outside the picture is clipped, a missing one stays null. */
export function readRecord({ kind, rect = null, frame = null, value = null, text = "", confidence = null, at = 0 }, now = Date.now()) {
  const f = frame && frame.w > 0 && frame.h > 0 ? { w: frame.w, h: frame.h } : null;
  let r = null;
  if (rect && Number.isFinite(rect.x + rect.y + rect.w + rect.h)) {
    const x0 = Math.max(0, Math.round(rect.x)), y0 = Math.max(0, Math.round(rect.y));
    const x1 = f ? Math.min(f.w, Math.round(rect.x + rect.w)) : Math.round(rect.x + rect.w), y1 = f ? Math.min(f.h, Math.round(rect.y + rect.h)) : Math.round(rect.y + rect.h);
    if (x1 > x0 && y1 > y0) r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  const c = confidence == null ? null : Math.max(0, Math.min(1, +confidence));
  return { kind, rect: r, frame: f, value, text: String(text || ""), confidence: c, at: at || 0, ageMs: at ? Math.max(0, now - at) : null };
}

/** A record's rect as fractions of the picture (0..1), for a preview of any size; null without rect or frame. */
export function rectFractions(rec) {
  if (!rec?.rect || !rec.frame) return null;
  const { rect: r, frame: f } = rec; return { x: r.x / f.w, y: r.y / f.h, w: r.w / f.w, h: r.h / f.h };
}

/** Text drawn next to a box on the preview: "HP 1234/5678", with the age when the read is old. */
export function readLabel(rec) {
  if (!rec || rec.value == null) return "";
  const v = rec.value, base = rec.kind === "hp" || rec.kind === "mp" ? `${rec.kind.toUpperCase()} ${v.cur}/${v.max}` : rec.kind === "exp" ? `EXP ${v.cur} (${v.pct}%)` : rec.kind === "level" ? `Lv ${v}` : rec.kind === "map" ? String(v.name ?? rec.text) : `${v.name ?? rec.text}${v.up ? "" : " (off)"}`;
  return rec.ageMs != null && rec.ageMs > 2000 ? `${base} · ${Math.round(rec.ageMs / 1000)} s ago` : base;
}
