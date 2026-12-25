// Wiki page: items that quests hand out, so they can be got. Paged and searched by the hub (/api/wiki/quest-rewards);
// every quest name opens that quest on the game page, every item name its item page.
import { html, nothing, live, draw, fresh } from "/shared/js/view.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { itemLink } from "/shared/js/item-link.mjs";
import { createSeq } from "./web-logic.mjs";
import { $, get, named } from "./wiki-items.mjs";

const LIMIT = 100;
const S = { q: "", sort: "item", offset: 0 };
const SORTS = [["item", "Item"], ["quest", "Quest"], ["min_level", "Quest level"], ["npc", "NPC"]];
const seq = createSeq();
/** @type {any} */ let timer = 0;

const COLS = [
  { key: "item", label: "Item", cell: (r) => named(r, r.hub_id ? html`<a href=${"/wiki/item.html?id=" + r.hub_id}>${r.item}</a>` : itemLink({ name: r.item })) },
  { key: "count", label: "Count", num: true },
  { key: "phase", label: "Given", cell: (r) => (r.phase === "start" ? "when you accept" : "on completion") },
  { key: "quest", label: "Quest", cell: (r) => html`<a href=${"/wiki/game.html#quests/" + r.quest_id}>${r.quest}</a>` },
  { key: "min_level", label: "Min level", num: true },
  { key: "npc", label: "Start NPC", cell: (r) => r.npc || "—" },
];

async function load() {
  const mine = seq.next(), qs = new URLSearchParams({ limit: String(LIMIT), offset: String(S.offset), sort: S.sort });
  if (S.q) qs.set("q", S.q);
  const box = $("#qr-table");
  try {
    const d = await get("/api/wiki/quest-rewards?" + qs);
    if (!seq.current(mine)) return;
    const step = (n) => () => { S.offset = Math.max(0, S.offset + n * LIMIT); load(); };
    draw(html`${tableView({ columns: COLS, rows: d.rows, sort: null, filters: false, empty: S.q ? "Nothing matches." : "No quest hands out an item." })}
      <p class="small">${d.total ? S.offset + 1 : 0}–${S.offset + d.rows.length} of ${d.total}
        <button type="button" class="btn btn--sm" @click=${step(-1)} ?disabled=${S.offset === 0}>Previous</button>
        <button type="button" class="btn btn--sm" @click=${step(1)} ?disabled=${S.offset + LIMIT >= d.total}>Next</button></p>`, box);
  } catch (e) { if (seq.current(mine)) draw(errorBanner({ message: "Could not read the quest rewards", error: e, onRetry: load }), box); }
}

export async function renderQuestRewards() {
  const search = (/** @type {any} */ e) => { S.q = e.target.value.trim(); S.offset = 0; clearTimeout(timer); timer = setTimeout(load, 250); };
  const sort = (/** @type {any} */ e) => { S.sort = e.target.value; S.offset = 0; load(); };
  fresh(tile("Quest rewards", html`<div class="filters">
      <label class="field"><span class="field__label">Search</span><input type="search" class="input" placeholder="Item, quest or NPC" .value=${live(S.q)} @input=${search}></label>
      <label class="field"><span class="field__label">Sort by</span><select class="select" @change=${sort}>${SORTS.map(([v, t]) => html`<option value=${v} ?selected=${v === S.sort}>${t}</option>`)}</select></label>
    </div><div id="qr-table">${nothing}</div>`, { sub: "Items you can get from a quest, from the game's own quest data." }), $("#view-questrewards"));
  await load();
}
