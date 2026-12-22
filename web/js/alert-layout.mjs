// Alert layout (M6): icon and key as one linked unit, where it sits next to the text, which part is on top, and the text itself.
// Drawn by overlay-render.mjs (the same code MWatch follows); saved to /api/overlay at once, with a live preview and save state.
import { html, draw, nothing } from "/shared/js/view.mjs";
import { upgrade, render, PLACES, KEY_PLACES } from "/hub/overlay-render.mjs";

const NAMES = { left: "Left of the text", right: "Right of the text", top: "Above the text", bottom: "Below the text", overlay: "Over the text (centred)" };
const KEYNAMES = { right: "Right of the icon", left: "Left of the icon", top: "Above the icon", bottom: "Below the icon", overlap: "Overlapping the icon's corner" };
const FRONT = [["key", "Key on top"], ["icon", "Icon on top"], ["text", "Text on top"]];

/** One layout editor with a live, animated preview of the alert it is placed next to (Buffs: a buff alert; Vitals: the HP and MP alerts). Buff alerts and HP/MP alerts
 * share ONE saved design (/api/overlay "design"); every instance edits it. The preview runs the real animation (overlay-render animate) at 12 frames a second at most,
 * only while it is on screen, and stands still for people who asked for less motion.
 * @param {HTMLElement} root @param {{ onSaved?: () => void, title?: string, label?: string, id?: string, values?: () => { buff: string, key: string } }} o */
export function mountAlertLayout(root, { onSaved, title = "Alert layout (buffs, HP and MP)", label = "Alert layout", id = "alert-layout", values: getValues } = {}) {
  let D = upgrade(null), state = "Loading the saved design…", timer = 0, cv = null, loaded = false;
  const values = { buff: "Haste", key: "F1", iconImg: null };
  const sync = () => { if (getValues) Object.assign(values, getValues()); };
  const A = () => D.arr;
  const paint = () => {
    if (!cv) return;
    const w = cv.clientWidth || 640, h = Math.round(w * 9 / 16), dpr = devicePixelRatio || 1;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext("2d"); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "#1b2230"; ctx.fillRect(0, 0, cv.width, cv.height);
    sync(); render(ctx, cv.width, cv.height, D, values, still ? 0 : (performance.now() - t0) / 1000, true);
  };
  const t0 = performance.now(), still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frame = () => { if (cv?.isConnected && cv.offsetParent && !document.hidden && !still && D.anim !== "none") paint(); };
  setInterval(frame, 83);   // 12 frames a second at most, only while the canvas is shown
  const save = async () => {
    state = "Saving…"; view();
    try {
      const r = await fetch("/api/overlay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ design: D }) });
      state = r.ok ? `Saved ${new Date().toLocaleTimeString()}` : `Not saved (${r.status})`;
      if (r.ok) onSaved?.();
    } catch { state = "Not saved: the hub is not running"; }
    view();
  };
  const change = (fn) => { fn(); D = upgrade(D); state = "Saving…"; view(); clearTimeout(timer); timer = /** @type {any} */ (setTimeout)(save, 500); };
  const num = (label, get, apply, min, max, step, unit = "") => html`<label class="fld">${label}<span class="ui-range"><input type="range" min=${min} max=${max} step=${step} .value=${String(get())} aria-label=${label} @input=${(e) => change(() => apply(Number(/** @type {any} */ (e.target).value)))}><output>${get()}${unit}</output></span></label>`;
  const sel = (label, get, apply, opts) => html`<label class="fld">${label}<select @change=${(e) => change(() => apply(/** @type {any} */ (e.target).value))}>${opts.map(([v, n]) => html`<option value=${v} ?selected=${v === get()}>${n}</option>`)}</select></label>`;
  const chk = (label, get, apply) => html`<label class="opt"><input type="checkbox" .checked=${get()} @change=${(e) => change(() => apply(/** @type {any} */ (e.target).checked))}> ${label}</label>`;
  function view() {
    const a = A();
    draw(html`<section class="tile-surface" data-bento-def="1" data-bento-id=${id} aria-label=${label}>
      <h2>${title}</h2>
      <p class="note">Icon and key stay together and scale together. Everything below changes the preview at once and is saved by itself. MWatch uses it within a few seconds.</p>
      <div class="ui-canvas-box"><canvas id=${id + "-cv"} aria-label="Preview of the alert on a game window" role="img"></canvas></div>
      <div class="row"><span class="note" role="status" id=${id + "-st"}>${state}</span></div>
      <div class="ui-auto-grid">
        ${chk("Use the linked icon and key layout", () => a.on, (v) => { D.arr.on = v; })}
        ${a.on ? html`${chk("Show the icon", () => a.icon, (v) => { D.arr.icon = v; })}${chk("Show the key", () => a.key, (v) => { D.arr.key = v; })}` : nothing}
      </div>
      ${a.on ? html`<div class="ui-auto-grid">
        ${sel("Icon and key sit", () => a.place, (v) => { D.arr.place = v; }, PLACES.map((p) => [p, NAMES[p]]))}
        ${sel("Key sits", () => a.keyPlace, (v) => { D.arr.keyPlace = v; }, KEY_PLACES.map((p) => [p, KEYNAMES[p]]))}
        ${sel("Which is on top", () => a.front, (v) => { D.arr.front = v; }, FRONT)}
        ${num("Icon size (x text size)", () => a.iconScale, (v) => { D.arr.iconScale = v; }, 0.5, 4, 0.1)}
        ${num("Key size (% of icon)", () => Math.round(a.keyRatio * 100), (v) => { D.arr.keyRatio = v / 100; }, 20, 150, 5, " %")}
        ${a.keyPlace === "overlap" ? num("Overlap (% of the key)", () => Math.round(a.overlap * 100), (v) => { D.arr.overlap = v / 100; }, 0, 100, 5, " %") : nothing}
        ${num("Gap between parts (px at 1080p)", () => a.gap, (v) => { D.arr.gap = v; }, -40, 80, 1)}
      </div>` : html`<p class="note">Off: the picture and key appear where {icon} and {key} are in the text.</p>`}
      <h3>Text</h3>
      <div class="ui-auto-grid">
        <label class="fld">Text <input .value=${D.text} maxlength="120" aria-label="Alert text" @input=${(e) => change(() => { D.text = /** @type {any} */ (e.target).value; })}></label>
        ${num("Text size (% of game width)", () => D.size, (v) => { D.size = v; }, 1, 12, 0.25)}
        <label class="fld">Text colour <input type="color" .value=${D.color} aria-label="Text colour" @input=${(e) => change(() => { D.color = /** @type {any} */ (e.target).value; })}></label>
        ${num("Across (%)", () => D.x, (v) => { D.x = v; }, 0, 100, 0.5)}${num("Down (%)", () => D.y, (v) => { D.y = v; }, 0, 100, 0.5)}
      </div>
    </section>`, root);
    cv = /** @type {HTMLCanvasElement} */ (root.querySelector("canvas")); paint();
  }
  const fetchDesign = async () => {
    try { const j = await (await fetch("/api/overlay")).json(); D = upgrade(j.design); state = "Loaded the saved design"; loaded = true; }
    catch { state = "The hub is not running: changes cannot be saved"; }
    view();
  };
  fetchDesign();
  addEventListener("resize", paint);
  view();
  return { refresh: () => { if (loaded) view(); }, reload: fetchDesign };
}
