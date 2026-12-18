# MSClassic Hub (or1ns-web-msclassic-hub): database, API, Wiki and game data

<!-- shared:begin -->
> **How this is made.** I'm a software developer (or1n). I build and learn in the open and use AI coding assistants, mainly Claude (Anthropic), to draft, review and explain code. I design, test and decide every change myself. This is stated openly.
<!-- shared:end -->

<!-- credits:begin -->
## Thanks and credits

MapleStory and all its art, sprites, icons and game data are by Nexon (originally Wizet). The game art and data used here were extracted from the MapleStory Classic client at `C:/Nexon/Library/maplestorycw` (client version 779, extracted 13 Dec 2026), with our own extractor, `msclassic/apps/hub/tools/wz` (a PKG1 `.wz` reader and an encrypted `.ms` pack reader; `ms-file.mjs` is ported from [WzComparerR2](https://github.com/Kagamia/WzComparerR2), MIT), by or1n. Used non-commercially; all rights belong to Nexon.

Open source, and no credit is taken for any dataset. Only what the game client does not hold comes from players' sites, which belong to their makers: prices, price history, sold lists, player-gathered drops and formulas from [cozy.markets](https://cozy.markets/), [meso.watch](https://meso.watch/), [meowdb](https://meowdb.com/msclassic), [ClassicRank](https://classicrank.com/), [g2g.com](https://www.g2g.com/) and [henesys.gg](https://henesys.gg/) (a guide used in the Sin workbook). Thank you.
<!-- credits:end -->

> The local database, API, Wiki web app and game data for everything MapleStory Classic: items by category, parameters, prices, listings, sales, buffs, NPC shops, formulas and guides.

Part of [or1n's web apps](https://github.com/or1n/or1ns-web-apps) · repo `or1ns-web-msclassic-hub` · app, database and data in one place

## What it holds
- **Back end** (`server.mjs`, `routes-*.mjs`, `lib/`): SQLite database (`node:sqlite`), the API for the apps and the Chrome extension, parsers for meowdb item cards and filing routes for the data the extension posts (prices, sold lists, crafting, NPC shops, the all-items index, fashion).
- **Front end** (`web/`, served at `/hub/`): the Wiki, to browse every item, parameter, price, sale, buff and reference page.
- **Game data** (`data/`): market scans, reference datasets (`data/reference/*.json`: crafting, NPC shops, fashion, looks, crates), item knowledge, catalog, rules. Not included: databases, saved profiles and holdings. The hub saves no page captures.
- **Game formulas** (`formulas/`): combat, EXP, growth, spawn and pet maths with tests, used by the apps through `/formulas/`.

## Run
`node server.mjs` (or `Start MSClassic Hub.cmd`), then open http://127.0.0.1:8770/hub/

## Built with
Node.js 22+, SQLite, vanilla JavaScript on the shared UI.

## Related repos
| Repo | Relation |
| --- | --- |
| [or1ns-web-apps](https://github.com/or1n/or1ns-web-apps) | umbrella: links every repo as a submodule |
| [or1ns-web-shared](https://github.com/or1n/or1ns-web-shared) | used by this repo (UI and UX) |
| [or1ns-web-msclassic-sin-builder](https://github.com/or1n/or1ns-web-msclassic-sin-builder), [scroll-lab](https://github.com/or1n/or1ns-web-msclassic-scroll-lab), [nx-portfolio](https://github.com/or1n/or1ns-web-msclassic-nx-portfolio), [potions](https://github.com/or1n/or1ns-web-msclassic-potion-market) | use this repo |
| [or1ns-web-msclassic-market-chromium-extension](https://github.com/or1n/or1ns-web-msclassic-market-chromium-extension) | posts specific fields to this repo (it sends no whole pages) |

## Data and privacy
This repo holds methods and shared game data. Personal data (profiles, holdings, databases) stays on the PC and is never committed.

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

## Direct filing, no page captures (December 2026)
The hub never reads or saves a page capture. The extension posts declared fields and the hub files them in its own stores. `POST /api/research/capture` is gone, with its blob store, de-duplication script, readable-page rebuild and the capture scan of sold lists.
| Data | Route (body) | Stored in |
| --- | --- | --- |
| Recipes | `POST /api/crafting` `{ source?, captured_at?, recipes: [{ discipline, kind, level, name, exp, ingredients: [{ name, qty }], cost, available, makes? }] }` | `data/reference/crafting.json` |
| NPC shops | `POST /api/npc-shops` `{ source?, captured_at?, shops: [{ town, title, price_set, map, active, items: [{ name, price, rank, gender }] }] }` | `data/reference/npc-shops.json` (cheapest price per item is computed here) |
| Hair and face lists | `POST /api/looks-available` `{ source?, rows: [{ kind, gender, name, source: starter|mystery|signature, period, rate }] }` | `data/reference/looks-available.json` |
| Fashion | `POST /api/fashion` `{ items?: [{ id, ... }], crates?: [{ id, opensOn, ... }], beauty?: [{ kind, period, opensOn, pools }] }` (merged by id; the looks catalog and crate index follow) | `data/reference/fashion-items.json`, `fashion-releases.json`, `looks-catalog.json` |
| All-items index | `POST /api/item-index` `{ rows?: [{ top, sub, name, level }], links?: [{ id, name }] }` | database `items` (category, level, meowdb id) |
| meowdb price answers | `POST /api/meowdb/api-capture` `{ url, json, name?, world? }` (history or market summary) | database `daily_prices` and `meowdb_market`; shown on the item page (`meowdb_market`) |
| meso.watch sold lists | `POST /api/mesowatch/sold` | database `sales` |
| meso.watch world list | `POST /api/mesowatch/list` `{ world?, rows: [{ id: "basil:<game id>", name, category, price, p25, p75, low, high, trend, sold, askMedian, asks, sellThrough, lastSold, listingShops, lowData, history: [{ date, median, low, high, sold }] }] }` (max 5000 rows; ids are matched to items by game id, unmatched are counted, never guessed) | database `mesowatch_market` (latest row per item and world) and `daily_prices` (source `mesowatch`); item page field `mesowatch_market` |
| kerning.gg megaphone feed | `POST /api/megaphone/feed` `{ world?, rows: [{ name, level, stat_line, side: SELLING\|BUYING, price, vs_recent, seller, shouted_at (ISO), world }] }` (max 300 rows per post; de-duplicated on world, name, seller, price, shouted_at) | database `megaphone_feed`; the 7-day medians stay on `POST /api/megaphone` |
| cozy.markets public item list | the extension pages `/api/items` itself and posts `POST /api/price-points` (source `cozy.markets`) | as before |
| Nexon posts, megaphone, meso prices, cozy sales and prices | their existing routes (`/api/nexon/post`, `/api/megaphone`, `/api/meso-prices`, `/api/sales`, `/api/price-points`) | as before |

Each file is written atomically (temp file, then rename). `data/reference/<site>/pages/` holds readable pages that were saved earlier; they are served by `/api/reference` and read by the crate index, but nothing writes new ones.
**One-time hand-over:** at its first start after this change the hub files what the old saved folders held (meso.watch sold lists into `sales`, the saved meowdb price answers into `daily_prices` and `meowdb_market`) and logs a `[legacy-import]` line. The marker `legacy-capture-import` in `data/boot-jobs.json` then says the capture folders and `data/research/meowdb-api` can be deleted; the import code (`ingestMesoWatch`, `importMeowdbApiFolder`) can go with them.
