// The overlay designer on the Vitals page: pick what shows, where each part goes, its size and look. Every change is saved at once (the overlays follow within 2 seconds)
// and shown in a live preview drawn by the same code as the overlay.
import { html, nothing, sty } from "/shared/js/view.mjs";
import { ANCHORS, STAT_ITEMS, TEXT_MODES, DEFAULT_LAYOUT, normalize } from "/formulas/vitals-layout.mjs";
import { hudView, loadFonts } from "/hub/js/vitals-hud.mjs";

const SAMPLE = { hp: { cur: 4210, max: 5678, pct: 74 }, mp: { cur: 890, max: 1234, pct: 72 }, exp: { cur: 13305678, pct: 49.28 }, stats: { perHour: 4_300_000, etaMs: 4_980_000, gained: 920_000, remaining: 13_694_480, levelUps: 1, elapsedMs: 3_200_000 } };
const PRESETS = {
  "Top center (default)": {},
  "Bottom row": { together: { anchor: "bottom-center", orientation: "horizontal", dy: -9 }, stats: { orientation: "row" } },
  "Left column": { together: { anchor: "middle-left", orientation: "vertical", dx: 1, dy: 0 }, stats: { orientation: "column" } },
  "Bars only": { together: { panel: false }, stats: { show: false } },
  "Spread out": { mode: "separate" },
};
const ANCHOR_TIP = (a) => a.replace("-", " ");

/** @param {{ onChange: () => void, getReading: () => any, toast?: (msg: string) => void }} o */
export function createDesigner({ onChange, getReading, toast }) {
  let L = normalize({}), fonts = null, timer = 0, open = true, saving = "";
  const set = (fn) => { fn(L); L = normalize(L); view.changed(); schedule(); };
  const schedule = () => { clearTimeout(timer); saving = "Saving…"; timer = /** @type {any} */ (setTimeout)(save, 400); };
  async function save() {
    try { const r = await fetch("/api/vitals/layout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(L) }); const j = await r.json(); if (j.layout) L.rev = j.layout.rev; saving = "Saved"; }
    catch { saving = "Could not save"; toast?.("Could not save the overlay design"); }
    onChange();
  }
  const view = { changed: onChange };
  async function init() { try { const j = await (await fetch("/api/vitals/layout")).json(); L = normalize(j.layout); } catch { /* defaults */ } fonts = await loadFonts(); onChange(); }

  const num = (label, get, apply, min, max, step = 1, unit = "") => html`<label class="fld">${label}<span class="rng"><input type="range" min=${min} max=${max} step=${step} .value=${String(get())} @input=${(e) => set(() => apply(Number(/** @type {any} */ (e.target).value)))} aria-label=${label}><output>${get()}${unit}</output></span></label>`;
  const chk = (label, get, apply) => html`<label class="opt"><input type="checkbox" .checked=${get()} @change=${(e) => set(() => apply(/** @type {any} */ (e.target).checked))}> ${label}</label>`;
  const sel = (label, get, apply, options) => html`<label class="fld">${label}<select @change=${(e) => set(() => apply(/** @type {any} */ (e.target).value))}>${options.map(([v, n]) => html`<option value=${v} ?selected=${v === get()}>${n}</option>`)}</select></label>`;
  const grid = (label, get, apply) => html`<fieldset class="anch"><legend>${label}</legend><div class="a9" role="radiogroup" aria-label=${label}>${ANCHORS.map((a) => html`<button type="button" role="radio" aria-checked=${a === get()} class=${a === get() ? "on" : ""} title=${ANCHOR_TIP(a)} aria-label=${ANCHOR_TIP(a)} @click=${() => set(() => apply(a))}></button>`)}</div></fieldset>`;

  function barBlock(id, name) {
    const o = L.bars[id];
    return html`<div class="blk">${chk(name, () => o.show, (v) => { L.bars[id].show = v; })}<div class="blk-body" ?hidden=${!o.show}>
      <div class="grid">${num("Width", () => o.w, (v) => { L.bars[id].w = v; }, 60, 900, 5, " px")}${num("Height", () => o.h, (v) => { L.bars[id].h = v; }, 8, 80, 1, " px")}
      ${sel("Text", () => o.text, (v) => { L.bars[id].text = v; }, TEXT_MODES.map((t) => [t, { both: "Value and percent", value: "Value only", percent: "Percent only", none: "No text" }[t]]))}</div>
      ${L.mode === "separate" ? html`<div class="grid">${grid(`${name} position`, () => o.anchor, (a) => { L.bars[id].anchor = a; })}${num("Across", () => o.dx, (v) => { L.bars[id].dx = v; }, -50, 50, 0.5, " %")}${num("Down", () => o.dy, (v) => { L.bars[id].dy = v; }, -50, 50, 0.5, " %")}</div>` : nothing}</div></div>`;
  }

  function panel() {
    const T = L.together, S = L.stats;
    return html`<div class="dz ui-flow-grid">
      <div class="row ui-flow-grid__full"><div class="seg" role="group" aria-label="Presets">${Object.entries(PRESETS).map(([n, p]) => html`<button type="button" @click=${() => set(() => { L = normalize({ ...p, rev: L.rev, together: { ...p.together }, stats: { ...p.stats } }); })}>${n}</button>`)}</div>
        <span class="note" role="status">${saving}</span><button type="button" @click=${() => set(() => { L = normalize({ rev: L.rev }); })}>Reset design</button></div>
      <div class="grid ui-flow-grid__full">${sel("Look", () => L.style, (v) => { L.style = v; }, [["game", "The game's own gauges (real sprites)"], ["maple", "MapleStory classic (drawn)"], ["plain", "Plain"]])}${num("Size", () => L.scale, (v) => { L.scale = v; }, 40, 300, 5, " %")}${num("Opacity", () => L.opacity, (v) => { L.opacity = v; }, 20, 100, 5, " %")}${num("Level badge (manual, 0 = hidden)", () => L.level || 0, (v) => { L.level = v; }, 0, 300, 1, "")}${sel("Pixel scaling", () => (L.crisp === false ? "smooth" : "whole"), (v) => { L.crisp = v === "whole"; }, [["whole", "Whole steps (sharp)"], ["smooth", "Smooth (any size)"]])}
        ${sel("Placement", () => L.mode, (v) => { L.mode = v; }, [["together", "Together as one group"], ["separate", "Each part on its own"]])}</div>
      ${L.mode === "together" ? html`<div class="grid">${grid("Group position", () => T.anchor, (a) => { L.together.anchor = a; })}${sel("Direction", () => T.orientation, (v) => { L.together.orientation = v; }, [["vertical", "Stacked (one under another)"], ["horizontal", "Side by side"]])}
        ${num("Across", () => T.dx, (v) => { L.together.dx = v; }, -50, 50, 0.5, " %")}${num("Down", () => T.dy, (v) => { L.together.dy = v; }, -50, 50, 0.5, " %")}${num("Gap", () => T.gap, (v) => { L.together.gap = v; }, 0, 40, 1, " px")}${chk("Frame around the group", () => T.panel, (v) => { L.together.panel = v; })}</div>` : nothing}
      <div class="blk">${chk("Active buffs", () => L.buffs.show, (v) => { L.buffs.show = v; })}<div class="blk-body" ?hidden=${!L.buffs.show}>
        <div class="grid">${sel("Position", () => L.buffs.anchor, (v) => { L.buffs.anchor = v; }, [["auto", "Under the bars"], ...ANCHORS.map((a) => [a, ANCHOR_TIP(a)])])}${num("Picture size", () => L.buffs.size, (v) => { L.buffs.size = v; }, 14, 64, 1, " px")}
        ${L.buffs.anchor !== "auto" ? html`${num("Across", () => L.buffs.dx, (v) => { L.buffs.dx = v; }, -50, 50, 0.5, " %")}${num("Down", () => L.buffs.dy, (v) => { L.buffs.dy = v; }, -50, 50, 0.5, " %")}` : nothing}</div></div></div>
      ${barBlock("hp", "HP bar")}${barBlock("mp", "MP bar")}${barBlock("exp", "EXP bar")}
      <div class="blk">${chk("EXP numbers", () => S.show, (v) => { L.stats.show = v; })}<div class="blk-body" ?hidden=${!S.show}>
        <div class="items" role="group" aria-label="EXP numbers shown">${STAT_ITEMS.map(([k, n]) => chk(n, () => S.items[k], (v) => { L.stats.items[k] = v; }))}</div>
        <div class="grid">${sel("Arranged as", () => S.orientation, (v) => { L.stats.orientation = v; }, [["grid", "Two columns"], ["row", "One row"], ["column", "One column"]])}${num("Cell width", () => S.cellW, (v) => { L.stats.cellW = v; }, 90, 260, 2, " px")}</div>
        ${L.mode === "separate" ? html`<div class="grid">${grid("Numbers position", () => S.anchor, (a) => { L.stats.anchor = a; })}${num("Across", () => S.dx, (v) => { L.stats.dx = v; }, -50, 50, 0.5, " %")}${num("Down", () => S.dy, (v) => { L.stats.dy = v; }, -50, 50, 0.5, " %")}</div>` : nothing}</div></div></div>`;
  }

  /** The card: a live preview of a 1920 x 1080 game window, and the controls. */
  function card() {
    const r = getReading(), live = r && (r.hp || r.mp || r.exp), W = 1920, H = 1080;
    return html`<section class="tile-surface" data-bento-def="1" aria-label="Overlay design"><div class="row"><h2>Overlay design</h2><button type="button" @click=${() => { open = !open; onChange(); }} aria-expanded=${open}>${open ? "Hide" : "Show"} design</button></div>
      <p class="note">Used by the pop-out overlay and by MWatch over the game. ${live ? "The preview shows your live numbers." : "The preview shows sample numbers."}</p>
      ${open ? html`<div class="prevbox" role="img" aria-label="Preview of the overlay on a game window"><div class="prevstage" ${sty(`width:${W}px;height:${H}px;transform:scale(var(--ps,.3))`)}>${hudView(L, live ? r : SAMPLE, { w: W, h: H }, { fonts })}</div></div>${panel()}` : nothing}</section>`;
  }
  return { card, init, get layout() { return L; }, defaults: DEFAULT_LAYOUT };
}
