// The potion of an HP or MP alert: its picture (the owner's own game icons, searched by name) and the key to press. Saved per profile to
// /api/alerts/hpmp, the same config MWatch reads; all HP alerts (and all MP alerts) share it. lit-html.
import { html, nothing } from "/shared/js/view.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";

const picks = { hp: { q: "", items: null, timer: 0 }, mp: { q: "", items: null, timer: 0 } };
export function gaugeCard({ el, hpmp, card, redraw }) {
  const s = el.kind === "alert" ? el.trigger?.source : ""; if (s !== "hp" && s !== "mp") return nothing;
  const c = hpmp.config()[s], p = picks[s], name = s.toUpperCase();
  const search = async () => { p.items = await hpmp.potions(s, p.q); redraw(); };
  if (p.items === null && !p.asked) { p.asked = true; search(); }
  const save = (patch) => { hpmp.change(s, patch); redraw(); };
  const setKey = (e) => { if (e.key === "Tab") return; e.preventDefault(); save({ key: e.key === "Escape" || e.key === "Backspace" ? "" : e.key.length === 1 ? e.key.toUpperCase() : e.key }); };
  return card("potion", `${name} potion icon and key`, html`
    <label class="field">Key to press <input class="input ui-keycap" readonly .value=${c.key === " " ? "Space" : c.key} placeholder="click, press a key" aria-label=${name + " potion key"} title="Click, then press your potion key. Backspace or Esc clears it." @keydown=${setKey}></label>
    <div class="row">${c.icon ? itemIcon({ icon: c.icon, name: "Chosen potion" }, { size: 32 }) : html`<span class="note">No icon chosen yet.</span>`}</div>
    <label class="field">Find a potion <input class="input" type="search" placeholder=${"Search " + name + " potions"} .value=${p.q} @input=${(e) => { p.q = e.target.value; clearTimeout(p.timer); p.timer = setTimeout(search, 250); }}></label>
    <div class="ui-pick-grid">${(p.items || []).map((i) => html`<button type="button" class="ui-pick" aria-pressed=${String(c.itemId === i.id)} @click=${() => save({ itemId: i.id, icon: i.icon })}>${itemIcon({ icon: i.icon, name: i.name }, { size: 32 })}<span class="ui-pick__name">${i.name}</span></button>`)}</div>
    ${p.items === null ? html`<p class="note" role="status">Searching potions...</p>` : p.items.length ? nothing : html`<p class="note">No potion found.</p>`}`, null, `One choice for all ${name} low alerts.`);
}
