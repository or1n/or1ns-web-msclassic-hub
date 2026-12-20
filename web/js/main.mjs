// Data Hub: the physical form of the hub's database. Browse every item by the game's own categories, look at every parameter and source,
// the meowdb card, the market (listings, sales, history), buffs and the reference pages captured from other sites.
// Drawn with lit-html: each view is drawn fresh when it opens (fresh), its tables redraw in place on sort or filter (draw).
import { main, status } from "./wiki-items.mjs";

main().catch((e) => { console.error(e); status("Error: " + e.message); });
