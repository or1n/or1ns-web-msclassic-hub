// UI gallery: every shared MapleStory component (buttons, tabs, window, gauge, checkbox, select, tooltip, sprite digits, scrollbar)
// at a chosen scale. Sprites come from the private atlas, or the flat demo stand-ins on a public clone.
import { html, render, sty } from "/shared/js/view.mjs";
import { initShell, loading } from "/shared/js/shell.mjs";
import { num } from "/shared/js/maple-num.mjs";

const state = { scale: 1, pct: 40, tab: 0 };
const root = /** @type {HTMLElement} */ (document.querySelector("#page"));
const status = document.querySelector("#status");
const draw = () => {
  document.documentElement.style.setProperty("--ms-scale", String(state.scale));
  if (status) status.textContent = `Scale ${state.scale}x, sharp (nearest-neighbour)`;
  render(html`
    <section class="tile-surface stack">
      <h2>Scale</h2>
      <div class="row">${[1, 1.5, 2, 3, 4].map((s) => html`<button class="ms-btn" type="button" aria-pressed=${String(state.scale === s)} @click=${() => { state.scale = s; draw(); }}>${s}x</button>`)}</div>
    </section>
    <section class="tile-surface stack">
      <h2>Buttons</h2>
      <div class="row"><button class="ms-btn" type="button">OK</button><button class="ms-btn" type="button" disabled>Disabled</button><button class="ms-btn" type="button" aria-busy="true">Busy</button></div>
    </section>
    <section class="tile-surface stack">
      <h2>Tabs</h2>
      <div class="row" role="tablist">${["Equip", "Use", "Etc"].map((t, i) => html`<button class="ms-tab" role="tab" type="button" aria-selected=${String(state.tab === i)} @click=${() => { state.tab = i; draw(); }}>${t}</button>`)}</div>
    </section>
    <section class="tile-surface stack">
      <h2>Window</h2>
      <div class="ms-window" ${sty("max-width: 24rem")}><div class="ms-window__bar">Equipment</div><div class="ms-window__body">Frame from the game's own tooltip piece, title bar from the drag bar.</div></div>
    </section>
    <section class="tile-surface stack">
      <h2>Gauge (progress ${state.pct}%)</h2>
      <div class="ms-gauge" ${sty("max-width: 24rem")} role="progressbar" aria-label="Progress" aria-valuenow=${state.pct} aria-valuemin="0" aria-valuemax="100"><i ${sty(`--p:${state.pct}`)}></i></div>
      <input type="range" min="0" max="100" .value=${String(state.pct)} aria-label="Progress" @input=${(/** @type {Event} */ e) => { state.pct = Number(/** @type {HTMLInputElement} */ (e.target).value); draw(); }}>
    </section>
    <section class="tile-surface stack">
      <h2>Controls</h2>
      <div class="row"><label><input class="ms-check" type="checkbox" checked> Check</label>
        <select class="ms-select" aria-label="Choice"><option>One</option><option>Two</option></select>
        <span class="ms-tip">Tooltip text</span></div>
    </section>
    <section class="tile-surface stack">
      <h2>Digits</h2>
      <div class="row">${num(1234567890)} ${num(407)} ${num(15)}</div>
    </section>
    <section class="tile-surface stack">
      <h2>Scrollbar</h2>
      <div tabindex="0" role="region" aria-label="Scrollbar sample" ${sty("height: 6rem; overflow: auto; max-width: 24rem")}>${Array.from({ length: 12 }, (_, i) => html`<p>Row ${i + 1}</p>`)}</div>
    </section>`, root);
};
await initShell({ appId: "wiki", defaultNav: "left", defaultShape: "soft", footer: { about: "Shared MapleStory components, shown live." } });
draw();
setTimeout(() => loading.done(), 80);
