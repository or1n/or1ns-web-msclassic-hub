// The HP / MP / EXP overlay drawn as a page: one function from (layout, reading, window size) to a lit-html template. Used by the pop-out overlay and by the live preview in the designer.
// "maple" style re-creates the look of the classic MapleStory interface (cream and navy panel, grooved gauges with banded fills, the game's own pixel font for numbers).
import { html, nothing, ref, sty } from "/shared/js/view.mjs";
import { arrange } from "/formulas/vitals-layout.mjs";
import { short, duration } from "/formulas/exp.mjs";

const BAR = { hp: ["HP", "hp"], mp: ["MP", "mp"], exp: ["EXP", "xp"] };
const fmt = (n) => Math.round(n).toLocaleString("en-US");

/** Numbers in the game's pixel font at any scale, sharp: drawn at the next whole step with hard pixels, then shown at the exact size (the browser smooths only the block edges). */
function sprite(text, name, k, fonts) {
  const f = fonts?.[name], s = Math.max(1, Math.ceil(k - 0.002));
  const paint = (cv) => { if (!cv || !f?.img) return; const by = new Map(f.glyphs.map((g) => [g.ch, g])); let w = 0; for (const c of text) w += by.get(c)?.w || 0;
    cv.style.width = `${(w * k).toFixed(2)}px`; cv.style.height = `${(f.height * k).toFixed(2)}px`;
    cv.width = Math.max(1, w * s); cv.height = f.height * s; const cx = cv.getContext("2d"); cx.imageSmoothingEnabled = false; let x = 0;
    for (const c of text) { const g = by.get(c); if (!g) continue; cx.drawImage(f.img, g.atlasX, 0, g.w, g.h, x * s, (g.oy || 0) * s, g.w * s, g.h * s); x += g.w; } };
  return html`<canvas role="img" aria-label=${text} ${ref(paint)}></canvas>`;
}

const SPRITES = "/data/sprites/hud/gauge/", LAB = { hp: [18, 13], mp: [21, 13], exp: [25, 13] };
/** The game's own gauge: the real frame (3 slices, so it fits any width) over the real fill, whole-number scale so every pixel is a block. */
function gameGauge(kind, pct, h) {
  const s = Math.max(1, Math.round(h / 16));
  return html`<div class="gauge" ${sty(`--gs:${s};--fill:url(${SPRITES}fill-${kind}.png);--frame:url(${SPRITES}frame-${kind}.png);--rest:${(100 - pct).toFixed(2)}%`)}><i></i><b></b></div>`;
}

/** The classic status bar's own bar: its HP / MP / EXP word, the gauge, and the numbers in the classic bar's bitmap font: "[cur/max]" for HP and MP, "cur[pct%]" for EXP. */
function gameBar(r, o, d, pct, fonts, sprites) {
  const exp = r.id === "exp", s = Math.max(1, Math.round(r.h / 16)), cur = Math.round(d.cur), p = exp ? pct.toFixed(2) : String(Math.round(pct));
  const both = o.text === "both", val = o.text === "value", per = o.text === "percent";
  const raw = o.text === "none" ? "" : exp ? (per ? `[${p}%]` : `${cur}${both ? `[${p}%]` : ""}`) : (per ? `[${p}%]` : `[${cur}/${Math.round(d.max)}]`);
  const label = BAR[r.id][0], plain = `${label} ${raw}`;
  return html`<div class="bar ${BAR[r.id][1]}" role="progressbar" aria-label=${label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(pct)} ${sty(`left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;--gs:${s}`)}>
    ${gameGauge(r.id, pct, r.h)}
    <u class="lab ${r.id}" role="img" aria-label=${label} ${sty(`--lw:${LAB[r.id][0]};--lh:${LAB[r.id][1]}`)}></u>
    <span class="ctxt">${raw && sprites && fonts ? sprite(raw, "statusbar-gauge", s, fonts) : html`<em>${val || both || per ? plain : ""}</em>`}</span></div>`;
}

function barView(r, L, rd, fonts, k, sprites) {
  const o = L.bars[r.id], d = rd[r.id], [label, cls] = BAR[r.id];
  if (!d) return nothing;
  const pct = Math.min(100, Math.max(0, r.id === "exp" ? d.pct ?? 0 : d.pct ?? (d.max ? (d.cur / d.max) * 100 : 0)));
  const val = r.id === "exp" ? fmt(d.cur) : `${fmt(d.cur)} / ${fmt(d.max)}`, raw = r.id === "exp" ? `${d.cur}` : `${d.cur}/${d.max}`, pctText = `${pct.toFixed(r.id === "exp" ? 2 : 0)}%`;
  if (L.style === "game") return gameBar(r, o, d, pct, fonts, sprites);
  const font = r.id === "exp" ? "mainbar-exp" : "mainbar-gauge", showVal = o.text === "both" || o.text === "value", showPct = o.text === "both" || o.text === "percent";
  return html`<div class="bar ${cls}" role="progressbar" aria-label=${label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(pct)} ${sty(`left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`)}>
    <div class="groove"><i ${sty(`transform:scaleX(${pct / 100})`)}></i></div>
    <b class="tag" ${sty(`font-size:${Math.max(8, r.h * 0.5)}px`)}>${label}</b>
    <span class="txt" ${sty(`font-size:${Math.max(8, r.h * 0.5)}px`)}>${showVal ? (sprites && fonts ? sprite(raw, font, Math.max(1, r.h / 12), fonts) : html`<em>${val}</em>`) : html`<em></em>`}${showPct ? html`<em>${pctText}</em>` : nothing}</span></div>`;
}
function statsView(r, L, rd, k) {
  const s = rd.stats || {}, val = { perHour: short(s.perHour ?? s.perHourSession), toLevel: duration(s.etaMs), gained: short(s.gained), left: short(s.remaining), levelUps: String(s.levelUps ?? 0), session: duration(s.elapsedMs) };
  return html`${r.cells.map((c) => html`<div class="cell" ${sty(`left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px;font-size:${Math.max(8, c.h * 0.62)}px`)}><small>${c.label}</small><b>${val[c.id] ?? "—"}</b></div>`)}`;
}

/** The status bar's "LV." plate with the level in its own digit font, at the top-left of the panel. Level: the reader's, else the manual one from the design. */
function levelBadge(A, L, reading) {
  const lv = Math.round(Number(reading?.level) || L.level || 0); if (L.style !== "game" || !A.panel || lv < 1) return nothing;
  const s = Math.max(1, Math.round(A.scale)), str = String(lv), x0 = Math.max(30, 46 - 11 * (str.length - 2));
  return html`<div class="lvbadge" role="img" aria-label=${`Level ${lv}`} ${sty(`left:${Math.max(0, A.panel.x - 76 * s)}px;top:${A.panel.y}px;--gs:${s}`)}>${[...str].map((c, n) => html`<u ${sty(`left:${(x0 + n * 11) * s}px;background-image:url(/data/sprites/ui/StatusBar/lvNumber/${c}.png)`)}></u>`)}</div>`;
}

/** The overlay for a window of size win. reading = { hp, mp, exp, stats } as the hub keeps it; fonts = the glyph fonts with .img loaded (optional). */
/** The buffs that are running (Maple Watch's reading of the game's buff row), as a row of icons under the bars; the time left is the number under each icon. */
function buffsView(A, buffs) {
  const on = (buffs || []).filter((b) => b.cls === "on" || b.cls === "low"); if (!on.length) return nothing;
  const k = Math.max(1, A.scale), sz = Math.round(26 * k), top = Math.round(Math.max(A.panel ? A.panel.y + A.panel.h : 0, ...A.parts.map((r) => r.y + r.h)) + 6 * k), left = A.panel ? A.panel.x : Math.min(...A.parts.map((r) => r.x));
  return html`<div class="buffs" role="list" aria-label="Active buffs" ${sty(`left:${left}px;top:${top}px;--bs:${sz}px;font-size:${Math.max(8, Math.round(9 * k))}px`)}>${on.map((b) => html`<figure role="listitem" class=${b.cls === "low" ? "low" : ""} title=${b.name}>${b.icon ? html`<img src=${b.icon} alt=${b.name}>` : html`<b>${b.name.slice(0, 2)}</b>`}<figcaption>${String(b.status || "").split(" · ")[0].replace(/^~/, "")}</figcaption></figure>`)}</div>`;
}

export function hudView(L, reading, win, { fonts = null, sprites = true, buffs = null } = {}) {
  const A = arrange(L, win), rd = { hp: reading?.hp, mp: reading?.mp, exp: reading?.exp, stats: reading?.stats };
  return html`<div class="hud ${L.style}" ${sty(`--k:${A.scale};opacity:${L.opacity / 100};width:${win.w}px;height:${win.h}px`)}>
    ${A.panel ? html`<div class="panel" ${sty(`left:${A.panel.x}px;top:${A.panel.y}px;width:${A.panel.w}px;height:${A.panel.h}px`)}></div>` : nothing}
    ${levelBadge(A, L, reading)}
    ${A.parts.map((r) => (r.id === "stats" ? statsView(r, L, rd, A.scale) : barView(r, L, rd, fonts, A.scale, sprites)))}
    ${buffsView(A, buffs)}</div>`;
}

export const imgOf = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
export async function loadFonts() { try { const j = await (await fetch("/data/game/vitals-fonts.json")).json(); await Promise.all(Object.values(j.fonts).map(async (f) => { f.img = await imgOf(f.atlas); })); return j.fonts; } catch { return null; } }
