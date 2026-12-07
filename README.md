# MSClassic Wiki (hub, database and game data)

<!-- shared:begin -->
> **How this is made.** I'm a software developer (or1n). I build and learn in the open and use AI coding assistants, mainly Claude (Anthropic), to draft, review and explain code. I design, test and decide every change myself. This is stated openly.
<!-- shared:end -->

<!-- credits:begin -->
## Thanks and credits

Open source, and no credit is taken for any dataset. The apps only gather what players can already see, to help players and to learn. Data and art belong to their makers: [cozy.markets](https://cozy.markets/), meso.watch, [meowdb](https://meowdb.com/msclassic), msclassicfashion.com, [maplestory.io](https://maplestory.io/), kerning.gg, henesys.gg, [OSMLib](https://osmlib.com/), and MapleStory by Nexon. Thank you.
<!-- credits:end -->

> The local database, API, Wiki web app and game data for everything MapleStory Classic: items by category, parameters, prices, listings, sales, buffs, NPC shops, formulas and guides.

Part of [or1n's web hub](https://github.com/or1n/or1ns-web-hub) · repo `or1ns-web-hub-msclassic-wiki` · app, database and data in one place

## What it holds
- **Back end** (`server.mjs`, `routes-*.mjs`, `lib/`): SQLite database (`node:sqlite`), the API for the apps and the Chrome extension, parsers for meowdb item cards, NPC shops, the all-items index, reference pages and meso.watch sold lists.
- **Front end** (`web/`, served at `/hub/`): the Wiki, to browse every item, parameter, price, sale, buff and reference page.
- **Game data** (`data/`): market scans, readable reference pages, item knowledge, catalog, rules. Not included: databases, saved profiles and holdings, raw page captures.
- **Game formulas** (`formulas/`): combat, EXP, growth, spawn and pet maths with tests, used by the apps through `/formulas/`.

## Run
`node server.mjs` (or `Start MSClassic Hub.cmd`), then open http://127.0.0.1:8770/hub/

## Built with
Node.js 22+, SQLite, vanilla JavaScript on the shared UI.

## Related repos
| Repo | Relation |
| --- | --- |
| [or1ns-web-hub](https://github.com/or1n/or1ns-web-hub) | umbrella: links every repo as a submodule |
| [or1ns-web-hub-shared](https://github.com/or1n/or1ns-web-hub-shared) | used by this repo (UI and UX) |
| [or1ns-web-hub-msclassic-sin-builder](https://github.com/or1n/or1ns-web-hub-msclassic-sin-builder), [scroll-lab](https://github.com/or1n/or1ns-web-hub-msclassic-scroll-lab), [nx-portfolio](https://github.com/or1n/or1ns-web-hub-msclassic-nx-portfolio), [potions](https://github.com/or1n/or1ns-web-hub-msclassic-potions) | use this repo |
| [or1ns-web-hub-msclassic-market-extension](https://github.com/or1n/or1ns-web-hub-msclassic-market-extension) | fills this repo with captured pages |

## Thanks and credits
This project is open source and takes no credit for any dataset. It only gathers what players can already see, to help players and to learn. All data belongs to its makers:
[cozy.markets](https://cozy.markets/) (market listings, prices, sales), [meso.watch](https://meso.watch/) (sold lists and price history), [meowdb / NiaMeowDB](https://meowdb.com/msclassic) (item cards, formulas, guides, NPC shops), [msclassicfashion.com](https://msclassicfashion.com/) (hair, face and skin ids), [maplestory.io](https://maplestory.io/) (item icons and sprites), [kerning.gg](https://kerning.gg/), [henesys.gg](https://henesys.gg/) and [OSMLib](https://osmlib.com/) (reference data), and MapleStory and its art by Nexon. Thank you to everyone who builds and shares these.

## Data and privacy
This repo holds methods and shared game data. Personal data (profiles, holdings, databases, raw captures of other sites) stays on the PC and is never committed.

## Saving changes
From the umbrella repo: `node scripts/sync.mjs "what changed"` checks only the changed files, runs the tests, refuses private-looking files, commits and pushes.

## Added in December 2026
- **Algorithms live here**: `formulas/scroll/` (scroll value, merching, hot ways, risk, option table), `formulas/sin/` (damage, build, whole-build search), `formulas/inflation.mjs`, `formulas/market-model.mjs`, and the text of every app's Math and logic panel in `formulas/math/` (compass, sin, lab, nx, potions). Apps import them from `/formulas/...`.
- **Endpoints**: `/api/inflation`, `/api/market-calibration`, `/api/coverage` (what the hub holds per kind of item and source), `/api/scan-plan` (what to scan), `/api/crate-queue` (history sets for the extension), `/api/prefs` and `/api/storage` (your settings and where they live).
- **Wiki Data page** (`/hub/data.html`): coverage per kind of item and source with last-seen ages, and the scan builder.
- **Your settings** are a JSON file in the user data folder (`work-files/userdata/MSClassicSuite/hub-user`), not the database.
- **Extension jobs**: `list-prices`, `items-scan`, `equip-db`, `history-scan` (long history for many items from meowdb).
- Check everything with `node scripts/doctor.mjs` in the umbrella repo.

## Items that share a name
A male and a female "Black Cloth Vest", or the "Blue Moon" earring and the "Blue Moon" top, are different items. Their stats are stored per item (`name#id` in `item_stats`, see `statKey` and `itemStatsForRows` in `lib/db.mjs`); an item with a unique name keeps the plain name key. A shared meowdb id is kept only on the item whose type matches the card. If an item shows no stats after an update, read its list again (extension job `equip-db`).

## What changed (December 2026)
- Wiki NPC shops: Citizenship / Regular filter and an Area (town) filter.
- Wiki sub-pages (Data, Algorithms) carry the header tabs and link to the matching Wiki view.
- Per-listing stats: item stats are stored per item when names are shared (`name#id`).
- Sin star sets: `per_set` drives the set count (Mokbi 700 per set).
