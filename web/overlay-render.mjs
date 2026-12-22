// Draws the Maple Watch alert exactly as MWatch's overlay window does (MWatch/Services/AlertRender.cs follows the same steps).
// Keep the two in step: same layout, effects and animation maths, all sized from the game window (W x H).
//
//   design: { text: "Recast {buff} · press {key}", font, weight, italic, size (% of W), color, opacity (%), x, y (% of W/H),
//             effect: none|outline|double|glow|neon|shadow|3d, effectColor, effectW (px at 1080p),
//             anim: none|pulse|blink|bob|shake|slide, speed (s), show (s),
//             tokens: { buff: { color, weight, scale, italic }, key: { ... } } }

import { layoutAura, aura2FromDesign, adaptStored } from "./js/aura-layout.mjs";
import { drawBar } from "./overlay-bar.mjs";
import { drawVitalsBar } from "./overlay-vitals-look.mjs";
export { layoutAura, aura2FromDesign, adaptStored };

export const DEFAULT = {
  v: 2, text: "{icon} Recast {buff} · press {key}", font: "Segoe UI", weight: 700, italic: false, size: 3, color: "#ffd23f", opacity: 100,
  x: 50, y: 22, effect: "outline", effectColor: "#000000", effectW: 3, anim: "pulse", speed: 0.8, show: 6,
  tokens: { buff: { color: "#ffffff", weight: 900, scale: 1.1, italic: false }, key: { color: "#7fdbff", weight: 700, scale: 1, italic: false }, icon: { color: "#ffffff", weight: 400, scale: 1.4, italic: false } },
  // linked layout (M6): icon and key are one unit that scales with the alert; off = the old behaviour ({icon} and {key} sit in the text)
  arr: { on: false, text: true, icon: true, key: true, place: "left", keyPlace: "overlap", front: "key", iconScale: 1.6, keyRatio: 0.6, overlap: 0.4, gap: 8 },
};
export const PLACES = ["left", "right", "top", "bottom", "overlay"];
export const KEY_PLACES = ["right", "left", "top", "bottom", "overlap"];
export const FRONTS = ["text", "icon", "key"];
export const EFFECTS = ["none", "outline", "double", "glow", "neon", "shadow", "3d"];
export const ANIMS = ["none", "pulse", "blink", "bob", "shake", "slide"];

/** Old designs (v1: stroke / strokeW / shadow fields) to v2. */
export function upgrade(d) {
  d = { ...DEFAULT, ...(d || {}) };
  if (!d.v || d.v < 2) {
    if (d.stroke) d.effectColor = d.stroke;
    if (d.strokeW != null) { d.effectW = Number(d.strokeW); d.effect = Number(d.strokeW) > 0 ? "outline" : "none"; }
    d.tokens = structuredClone(DEFAULT.tokens); d.v = 2;
  }
  d.tokens = { buff: { ...DEFAULT.tokens.buff, ...(d.tokens?.buff || {}) }, key: { ...DEFAULT.tokens.key, ...(d.tokens?.key || {}) }, icon: { ...DEFAULT.tokens.icon, ...(d.tokens?.icon || {}) } };
  d.arr = { ...DEFAULT.arr, ...(d.arr || {}) };
  const clampN = (v, lo, hi, def) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def; };
  d.arr.on = !!d.arr.on; d.arr.icon = d.arr.icon !== false; d.arr.text = d.arr.text !== false; d.arr.key = d.arr.key !== false;
  if (!PLACES.includes(d.arr.place)) d.arr.place = "left";
  if (!KEY_PLACES.includes(d.arr.keyPlace)) d.arr.keyPlace = "overlap";
  if (!FRONTS.includes(d.arr.front)) d.arr.front = "key";
  d.arr.iconScale = clampN(d.arr.iconScale, 0.5, 4, 1.6); d.arr.keyRatio = clampN(d.arr.keyRatio, 0.2, 1.5, 0.6); d.arr.overlap = clampN(d.arr.overlap, 0, 1, 0.4); d.arr.gap = clampN(d.arr.gap, -40, 80, 8);
  for (const k of ["weight", "size", "opacity", "x", "y", "effectW", "speed", "show"]) d[k] = Number(d[k]);
  return d;
}

/** The text split into parts: plain text uses the base style, {buff}, {key} and {icon} (the buff's picture) their own. */
export function runs(d, values) {
  const out = []; const re = /\{(buff|key|icon)\}/g; let i = 0, m;
  while ((m = re.exec(d.text))) {
    if (m.index > i) out.push({ part: "text", text: d.text.slice(i, m.index) });
    out.push({ part: m[1], text: m[1] === "icon" ? "■" : (values[m[1]] ?? m[1]) }); i = re.lastIndex;
  }
  if (i < d.text.length) out.push({ part: "text", text: d.text.slice(i) });
  return out.filter((r) => r.text.length);
}
export function styleOf(d, part) {
  if (part === "text") return { color: d.color, weight: d.weight, scale: 1, italic: !!d.italic, dx: Number(d.textDx) || 0, dy: Number(d.textDy) || 0 };
  const t = d.tokens[part]; return { color: t.color, weight: Number(t.weight), scale: Number(t.scale) || 1, italic: !!t.italic, mode: t.mode === "icon" ? "icon" : "text", dx: Number(t.dx) || 0, dy: Number(t.dy) || 0 };
}

/** Scale, opacity and offset (in em) of the animation at time t seconds. Same maths as AlertRender.Animate. */
export function animate(anim, t, speed) {
  speed = Math.max(0.2, speed); const phase = (t % speed) / speed, wave = Math.sin(phase * Math.PI * 2);
  switch (anim) {
    case "pulse": return { scale: 1 + 0.12 * wave, alpha: 1, dx: 0, dy: 0 };
    case "blink": return { scale: 1, alpha: phase < 0.5 ? 1 : 0.15, dx: 0, dy: 0 };
    case "bob": return { scale: 1, alpha: 1, dx: 0, dy: -0.3 * (wave + 1) / 2 };
    case "shake": return { scale: 1, alpha: 1, dx: 0.12 * Math.sin(phase * Math.PI * 4), dy: 0 };
    case "slide": { const k = Math.min(1, t / speed); return { scale: 1, alpha: k, dx: 0, dy: 0.4 * (1 - k) }; }
    default: return { scale: 1, alpha: 1, dx: 0, dy: 0 };
  }
}

const fontOf = (st, px, d) => `${st.italic ? "italic " : ""}${st.weight} ${px}px "${d.font}", "Segoe UI", sans-serif`;
const withAlpha = (hex, a) => { const n = parseInt(String(hex).slice(1), 16) || 0; return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

/** Lays out the runs; returns boxes in canvas px (for hit testing) and draws them when draw is true. */
export function render(ctx, W, H, d, values, t = 0, draw = true) {
  const a = animate(d.anim, t, d.speed), unit = H / 1080, base = W * d.size / 100 * a.scale;
  // mode "icon": {buff} draws the buff's picture, {key} a keyboard key with the letter on it (AlertRender does the same)
  const parts = runs(d, values).map((r) => {
    const st = styleOf(d, r.part), px = Math.max(6, base * st.scale);
    const as = r.part === "icon" || (r.part === "buff" && st.mode === "icon") ? "icon" : r.part === "key" && st.mode === "icon" ? "keycap" : "text";
    let w;
    if (as === "icon") w = px * 1.15;
    else if (as === "keycap") { const cap = capOf(r.text); if (cap) w = cap.width * capScale(px, cap.height) + px * 0.15; else { const l = keyLabel(r.text); w = Math.max(26, 8 + l.length * 7) / 26 * px + px * 0.15; } }
    else { ctx.font = fontOf(st, px, d); w = ctx.measureText(r.text).width; }
    return { ...r, st, px, as, w };
  });
  if (d.arr?.on) return renderLinked(ctx, d, parts, values, a, base, unit, draw, W, H);
  // layout "stack": the buff's picture on its own row, centred, with the rest (name, key) centred under it
  const icons = parts.filter((p) => p.as === "icon"), rest = parts.filter((p) => p.as !== "icon");
  const lines = d.layout === "stack" && icons.length && rest.length ? [icons, rest] : [parts];
  const lh = lines.map((l) => Math.max(...l.map((p) => p.px)) * 1.15), totalH = lh.reduce((a, b) => a + b, 0);
  let ly = H * d.y / 100 + a.dy * base - totalH / 2;
  const boxes = [];
  if (draw) { ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, d.opacity / 100 * a.alpha)); ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.miterLimit = 2; }
  lines.forEach((line, n) => {
    const cy = ly + lh[n] / 2; ly += lh[n];
    let x = W * d.x / 100 - line.reduce((s2, p) => s2 + p.w, 0) / 2 + a.dx * base;
    for (const p of line) {
      // each part can be nudged on its own (px at 1080p), to line parts up exactly
      const px0 = x + p.st.dx * unit, py0 = cy + p.st.dy * unit;
      boxes.push({ part: p.part, x: px0, y: py0 - p.px * 0.6, w: p.w, h: p.px * 1.2 });
      if (draw) { if (p.as === "icon") drawIcon(ctx, p, px0, py0, values.iconImg); else if (p.as === "keycap") drawKeycap(ctx, p, px0, py0); else drawRun(ctx, p, px0, py0, d, unit); }
      x += p.w;
    }
  });
  if (draw) ctx.restore();
  return boxes;
}

/** Linked layout: icon and key are one unit (key sized as a ratio of the icon, so both scale together); the unit sits left/right/top/bottom of the text or over it, with a chosen top-most part. */
function renderLinked(ctx, d, parts, values, a, base, unit, draw, W, H) {
  const A = d.arr, gap = A.gap * unit, texts = A.text === false ? [] : parts.filter((p) => p.part !== "icon" && p.part !== "key");   // arr.text off: the picture and key stand alone
  const textW = texts.reduce((s2, p) => s2 + p.w, 0), textH = texts.length ? Math.max(...texts.map((p) => p.px)) * 1.15 : 0;
  const iconPx = base * A.iconScale, keyPx = iconPx * A.keyRatio;
  const mk = (part, px) => {
    const st = styleOf(d, part), as = part === "icon" ? "icon" : st.mode === "icon" ? "keycap" : "text", text = part === "icon" ? "■" : String(values.key ?? "?"), q = { part, text, st, px, as, w: 0 };
    if (as === "icon") q.w = px * 1.15;
    else if (as === "keycap") { const cap = capOf(text); q.w = cap ? cap.width * capScale(px, cap.height) + px * 0.15 : Math.max(26, 8 + keyLabel(text).length * 7) / 26 * px + px * 0.15; }
    else { ctx.font = fontOf(st, px, d); q.w = ctx.measureText(text).width; }
    return q;
  };
  const ic = A.icon ? mk("icon", iconPx) : null, ky = A.key ? mk("key", keyPx) : null;
  const ih = ic ? ic.px : 0, iw = ic ? ic.w : 0, kh = ky ? ky.px * 1.15 : 0, kw = ky ? ky.w : 0;
  let mw = iw, mh = ih, ix = 0, iy = 0, kx = 0, kyy = 0;   // the unit: icon and key, origin top-left
  if (ic && ky) {
    const o = A.overlap;
    if (A.keyPlace === "right") { mw = iw + gap + kw; mh = Math.max(ih, kh); iy = (mh - ih) / 2; kx = iw + gap; kyy = (mh - kh) / 2; }
    else if (A.keyPlace === "left") { mw = iw + gap + kw; mh = Math.max(ih, kh); ix = kw + gap; iy = (mh - ih) / 2; kyy = (mh - kh) / 2; }
    else if (A.keyPlace === "top") { mw = Math.max(iw, kw); mh = ih + gap + kh; ix = (mw - iw) / 2; iy = kh + gap; kx = (mw - kw) / 2; }
    else if (A.keyPlace === "bottom") { mw = Math.max(iw, kw); mh = ih + gap + kh; ix = (mw - iw) / 2; kx = (mw - kw) / 2; kyy = ih + gap; }
    else { kx = iw - kw * o; kyy = ih - kh * o; mw = Math.max(iw, kx + kw); mh = Math.max(ih, kyy + kh); }
  } else if (ky) { mw = kw; mh = kh; }
  const hasM = !!(ic || ky), hasT = textW > 0;
  let tw, th, mx = 0, my = 0, tx = 0, ty = 0;
  if (A.place === "overlay" || !hasM || !hasT) { tw = Math.max(mw, textW); th = Math.max(mh, textH); mx = (tw - mw) / 2; my = (th - mh) / 2; tx = (tw - textW) / 2; ty = (th - textH) / 2; }
  else if (A.place === "left") { tw = mw + gap + textW; th = Math.max(mh, textH); my = (th - mh) / 2; tx = mw + gap; ty = (th - textH) / 2; }
  else if (A.place === "right") { tw = mw + gap + textW; th = Math.max(mh, textH); mx = textW + gap; my = (th - mh) / 2; ty = (th - textH) / 2; }
  else if (A.place === "top") { tw = Math.max(mw, textW); th = mh + gap + textH; mx = (tw - mw) / 2; tx = (tw - textW) / 2; ty = mh + gap; }
  else { tw = Math.max(mw, textW); th = mh + gap + textH; mx = (tw - mw) / 2; tx = (tw - textW) / 2; my = textH + gap; }
  const ox = W * d.x / 100 - tw / 2 + a.dx * base, oy = H * d.y / 100 - th / 2 + a.dy * base, boxes = [], items = [];
  if (hasT) items.push({ id: "text", go: () => { let x = ox + tx; const cy = oy + ty + textH / 2; for (const p of texts) { const px0 = x + p.st.dx * unit, py0 = cy + p.st.dy * unit; boxes.push({ part: p.part, x: px0, y: py0 - p.px * 0.6, w: p.w, h: p.px * 1.2 }); if (draw) drawRun(ctx, p, px0, py0, d, unit); x += p.w; } } });
  if (ic) items.push({ id: "icon", go: () => { const x = ox + mx + ix + ic.st.dx * unit, y = oy + my + iy + ih / 2 + ic.st.dy * unit; boxes.push({ part: "icon", x, y: y - ih / 2, w: iw, h: ih }); if (draw) drawIcon(ctx, ic, x, y, values.iconImg); } });
  if (ky) items.push({ id: "key", go: () => { const x = ox + mx + kx + ky.st.dx * unit, y = oy + my + kyy + kh / 2 + ky.st.dy * unit; boxes.push({ part: "key", x, y: y - kh / 2, w: kw, h: kh }); if (draw) { if (ky.as === "keycap") drawKeycap(ctx, ky, x, y); else drawRun(ctx, ky, x, y, d, unit); } } });
  items.sort((p, q) => (p.id === A.front ? 1 : 0) - (q.id === A.front ? 1 : 0));   // the chosen part is drawn last, so it is on top
  if (draw) { ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, d.opacity / 100 * a.alpha)); ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.miterLimit = 2; }
  for (const it of items) it.go();
  if (draw) ctx.restore();
  return boxes;
}

export function drawRun(ctx, p, x, y, d, unit) {
  ctx.font = fontOf(p.st, p.px, d);
  const w = Math.max(0, d.effectW) * unit, ec = d.effectColor, fill = p.st.color;
  const stroke = (width, color) => { if (width <= 0) return; ctx.lineWidth = width; ctx.strokeStyle = color; ctx.strokeText(p.text, x, y); };
  switch (d.effect) {
    case "outline": stroke(2 * w, ec); break;
    case "double": stroke(4 * w, ec); stroke(2 * w, "#ffffff"); break;
    case "glow": case "neon": {
      const c = d.effect === "neon" ? fill : ec, steps = 6;
      for (let i = steps; i >= 1; i--) stroke(2 * w * i, withAlpha(c, 0.10));
      if (d.effect === "neon") stroke(Math.max(1, unit), withAlpha("#ffffff", 0.9));
      break;
    }
    case "shadow": { ctx.fillStyle = withAlpha(ec, 0.8); const n = Math.max(1, Math.round(d.effectW)); for (let i = 1; i <= n; i++) ctx.fillText(p.text, x + i * unit, y + i * unit); stroke(Math.max(1, unit), ec); break; }
    case "3d": { ctx.fillStyle = ec; const n = Math.max(1, Math.round(d.effectW * 1.5)); for (let i = n; i >= 1; i--) ctx.fillText(p.text, x + i * unit, y + i * unit); break; }
  }
  ctx.fillStyle = fill; ctx.fillText(p.text, x, y);
}

// {icon}: the buff's picture, square, as tall as its font size, with a small gap after it (AlertRender.DrawIcon does the same)
// the game's own buff slot (UI/BuffIcon.img/IconBase, 32 x 32) goes behind the picture, hard pixels, as in the game's buff row
const SLOT = typeof Image === "function" ? Object.assign(new Image(), { src: "/data/sprites/ui/BuffIcon/IconBase/0.png" }) : null;
// no picture chosen yet: a marked empty slot with a "?", never a bare white square
function noPicture(ctx, x, y, s) {
  ctx.save(); ctx.fillStyle = "#101820cc"; ctx.fillRect(x, y, s, s); ctx.fillStyle = "#ffd94a"; ctx.font = `700 ${Math.round(s * 0.8)}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText?.("?", x + s / 2, y + s / 2); ctx.restore();
}
export function drawIcon(ctx, p, x, y, img) {
  const s = p.px;
  if (SLOT?.complete && SLOT.naturalWidth) { const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(SLOT, x, y - s / 2, s, s); ctx.imageSmoothingEnabled = pv; } if (!img || !img.complete || !img.naturalWidth) { noPicture(ctx, x, y - s / 2, s); return; }
  const prev = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(img, x, y - s / 2, s, s); ctx.imageSmoothingEnabled = prev;
}

// {key} as a keyboard key: light key face, darker rim, dark letter (AlertRender.DrawKeycap does the same)
export const KEY_LABEL = { PageDown: "Pdn", PageUp: "Pup", Home: "Hm", End: "End", Insert: "Ins", Delete: "Del", Control: "Ctrl", Escape: "ESC", Backspace: "Bksp", CapsLock: "Lock", ScrollLock: "Slk", Pause: "Brk", PrintScreen: "Psc", " ": "Space", Space: "Space", ArrowUp: "^", ArrowDown: "v", ArrowLeft: "<", ArrowRight: ">", Tab: "Tab", Enter: "Enter", Shift: "Shift", Alt: "Alt" };
export const keyLabel = (k) => KEY_LABEL[k] ?? (k.length === 1 ? k.toUpperCase() : k.slice(0, 4));
// {key} as the game's key-binding key: a small pixel key (light face, thin dark rim, soft shading, red letters with a white
// and a thin grey outline in the top-left), drawn at its real small size and scaled up with hard pixels (AlertRender does the same)
// ---- {key} from the game's own key pictures (data/sprites/keycaps, made by tools/keycaps/make-keycaps.mjs) ----
// Drawn from the 1x picture with nearest-neighbour enlargement (imageSmoothingEnabled = false): hard pixels, nothing blurred.
const BLUE_KEYS = /^(Esc|F\d{1,2}|Slk|Up|Down|Left|Right)$/;
const CAP_NAME = { Control: "Ctrl", Shift: "Shift", Alt: "Alt", " ": "Space", Space: "Space", Escape: "Esc", Insert: "Ins", Delete: "Del", Home: "Hm", End: "End", PageUp: "Pup", PageDown: "Pdn", ScrollLock: "Slk",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", "-": "Minus", "=": "Equals", "[": "LBracket", "]": "RBracket", "\\": "Backslash", ";": "Semicolon", "'": "Quote", "`": "Backtick", ",": "Comma", ".": "Period" };
let KEYCAPS = null; const CAP_IMG = new Map();
if (typeof fetch === "function" && typeof document !== "undefined") fetch("/data/sprites/keycaps/manifest.json").then((r) => (r.ok ? r.json() : null)).then((m) => { if (m) KEYCAPS = Object.fromEntries(m.keys.map((k) => [k.name, k])); capsReadyResolve?.(); }).catch(() => {});
const capName = (k) => CAP_NAME[k] ?? (/^[a-z0-9]$/i.test(k) ? k.toUpperCase() : /^f\d{1,2}$/i.test(k) ? k.toUpperCase() : k);
const capOf = (k) => KEYCAPS?.[capName(k)] ?? null;
let capsReadyResolve; export const capsReady = new Promise((r) => { capsReadyResolve = r; });
/** The picture of a key from the game's own key pictures at a whole-number scale (1 = real game pixels), or null when the key has none (or the list has not loaded). */
export const capUrl = (k, scale = 1) => { const n = capName(k); return KEYCAPS?.[n] ? `/data/sprites/keycaps/x${scale}/${BLUE_KEYS.test(n) ? "blue" : "red"}/${n}.png` : null; };
/** Whole-pixel scale only: every game pixel becomes the same N x N block, so the key stays pixel perfect at any alert size. */
const capScale = (px, h) => Math.max(1, Math.round(px / h));
function capImage(name) {
  const colour = BLUE_KEYS.test(name) ? "blue" : "red", url = `/data/sprites/keycaps/x1/${colour}/${name}.png`;
  let im = CAP_IMG.get(url); if (!im) { im = new Image(); im.src = url; CAP_IMG.set(url, im); }
  return im.complete && im.naturalWidth ? im : null;
}
export function drawKeycap(ctx, p, x, y) {
  const name = capName(p.text), cap = KEYCAPS?.[name], im = cap && capImage(name);
  if (im) { const s = capScale(p.px, im.naturalHeight), prev = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(im, x, y - im.naturalHeight * s / 2, im.naturalWidth * s, im.naturalHeight * s); ctx.imageSmoothingEnabled = prev; return; }
  drawKeycapFallback(ctx, p, x, y);
}
function drawKeycapFallback(ctx, p, x, y) {
  const label = keyLabel(p.text), kw = Math.max(26, 8 + label.length * 7), kh = 26;
  const c = document.createElement("canvas"); c.width = kw; c.height = kh; const k = c.getContext("2d");
  k.fillStyle = "#4b5160"; k.fillRect(1, 0, kw - 2, kh); k.fillRect(0, 1, kw, kh - 2);           // rim with clipped corners
  k.fillStyle = "#a9afba"; k.fillRect(1, 1, kw - 2, kh - 2);                                        // lower shade
  k.fillStyle = "#f7f8fa"; k.fillRect(2, 1, kw - 4, kh - 5); k.fillRect(1, 2, kw - 2, kh - 7);     // face
  k.fillStyle = "#dfe3e9"; k.fillRect(2, kh - 7, kw - 4, 2);                                        // face shading
  k.font = "bold 9px Tahoma, Verdana, sans-serif"; k.textBaseline = "top";
  const tx = 3, ty = 2;
  k.fillStyle = "#8d939c"; for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) k.fillText(label, tx + dx, ty + dy);
  k.fillStyle = "#ffffff"; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1]]) k.fillText(label, tx + dx, ty + dy);
  k.fillStyle = "#e8212b"; k.fillText(label, tx, ty);
  const s = p.px / kh, prev = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c, x, y - p.px / 2, kw * s, p.px); ctx.imageSmoothingEnabled = prev;
}

// ---- v3 aura (overlay spec section 2): boxes come from layoutAura (icon centred on the anchor), effects and animation as above ----
/** Draws one v3 aura (icon, key, text, bar) with its effects and animation; returns the layout boxes. draw=false only lays out (hit testing). */
export function renderAura(ctx, W, H, aura, values = {}, t = 0, draw = true) {
  const rawParts = (Array.isArray(aura?.display) ? aura.display : aura?.display?.parts) || [], barPart = rawParts.find((p) => p?.type === "bar"), barStyle = barPart?.style || "game", barLook = barPart?.look || aura?.look;   // adaptStored drops style
  aura = adaptStored(aura);   // stored v3 shape or the render shape
  const fx = { ...DEFAULT, ...(aura.effects || {}) }, measure = (s, px) => { ctx.font = `${fx.italic ? "italic " : ""}${fx.weight} ${px}px "${fx.font}", "Segoe UI", sans-serif`; return ctx.measureText(s).width; };
  const L = layoutAura(aura, { w: W, h: H }, { values, measure });
  if (!draw) return L;
  const a = animate(fx.anim, t, Number(fx.speed) || 0.8), unit = H / 1080, em = H * (Number(fx.size) || 3) / 100;
  ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, (Number(fx.opacity) || 100) / 100 * a.alpha)); ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.miterLimit = 2;
  ctx.translate(L.anchor.x + a.dx * em, L.anchor.y + a.dy * em); ctx.scale(a.scale, a.scale); ctx.translate(-L.anchor.x, -L.anchor.y);
  const parts = (Array.isArray(aura.display) ? aura.display : aura.display?.parts) || [];
  if (L.bar) { const b = L.bar, src = parts.find((p) => p.type === "bar")?.source || "hp", f = Math.max(0, Math.min(1, Number(values[`${src}Pct`] ?? 1)));
    const raw = String(values[src] ?? ""), value = raw && raw !== "-" ? `[${raw}]` : "", percent = `${src === "exp" ? (f * 100).toFixed(2) : Math.round(f * 100)}%`;
    if (!(barStyle === "game" && drawVitalsBar(ctx, b, src, f, barLook, { value, percent }))) drawBar(ctx, b, src, barStyle === "game" ? "plain" : barStyle, f, unit); }
  if (L.icon) drawIcon(ctx, { px: L.icon.h }, L.icon.x, L.icon.y + L.icon.h / 2, values.iconImg);
  if (L.key) { const text = String(values.key ?? "?"), q = { text, px: L.key.h }; drawKeycap(ctx, q, L.key.x, L.key.y + L.key.h / 2); }
  if (L.text && L.text.str) { const tx = parts.find((p) => p.type === "text") || {}, st = { color: fx.color, weight: Number(fx.weight), scale: 1, italic: !!fx.italic };
    drawRun(ctx, { text: L.text.str, st, px: L.text.px }, L.text.x, L.text.y + L.text.h / 2, fx, unit); void tx; }
  ctx.restore();
  return L;
}
/** A saved v2 design drawn through the v3 path (old data keeps rendering). */
export const renderDesign = (ctx, W, H, design, values, t, draw) => renderAura(ctx, W, H, aura2FromDesign(design), values, t, draw);
