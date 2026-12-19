# MSClassic Hub (or1ns-web-msclassic-hub): database, API, Wiki and game data

**The local server, database and Wiki behind the MapleStory Classic tools**

<!-- shared:begin -->
> **How this is made.** I'm a software developer (or1n). I build and learn in the open and use AI coding assistants, mainly Claude (Anthropic), to draft, review and explain code. I design, test and decide every change myself. This is stated openly.
<!-- shared:end -->

<!-- showcase:begin -->

[![Open repo](https://img.shields.io/badge/Open%20repo-or1ns--web--msclassic--hub-2ea043?style=for-the-badge&logo=github)](https://github.com/or1n/or1ns-web-msclassic-hub)

**MSClassic:** [Hub (Wiki)](https://github.com/or1n/or1ns-web-msclassic-hub) · [Sin Builder](https://github.com/or1n/or1ns-web-msclassic-sin-builder) · [Scroll Lab](https://github.com/or1n/or1ns-web-msclassic-scroll-lab) · [Market](https://github.com/or1n/or1ns-web-msclassic-market) · [NX Portfolio](https://github.com/or1n/or1ns-web-msclassic-nx-portfolio) · [Chrome extension](https://github.com/or1n/or1ns-web-msclassic-market-chromium-extension) · [Tray](https://github.com/or1n/or1ns-web-msclassic-tray)  
**Personal:** [Planner](https://github.com/or1n/or1ns-web-personal-planner) · [Resume Builder](https://github.com/or1n/or1ns-web-personal-resume) · [Invoices](https://github.com/or1n/or1ns-web-personal-invoices) · [Expense Splitter](https://github.com/or1n/or1ns-web-personal-splitter) · [App Inventory](https://github.com/or1n/or1ns-web-personal-app-inventory) · [Tray](https://github.com/or1n/or1ns-web-personal-tray)  
**Monoframe:** [Monoframe site](https://github.com/or1n/or1ns-web-monoframe)  
**Shared base:** [Shared UI/UX library](https://github.com/or1n/or1ns-web-shared)

**Theme.** The pixel-art MapleStory style, used only by the MapleStory Classic web apps, MWatch and the Chrome extension. It has a pixel loading bar with percent and time left.

### How the hub is layered

![How the hub is layered](docs/diagrams/hub-layers.svg)

### Screenshots

**Stack.** Back end: Node 26 with `node:http` and `node:sqlite`, a worker thread for export and backup, Server-Sent Events for live updates. Front end: ES modules with lit-html and the shared pixel UI library; the maths lives in `formulas/` on the server.

#### Wiki: items with prices

The Wiki item table with live prices, listings and sold history from the hub's database.

<img src="docs/screenshots/01-items.png" width="900" alt="Wiki: items with prices">

#### Data health

What data is fresh, stale or missing, read from the database by the server.

<img src="docs/screenshots/02-data-health.png" width="900" alt="Data health">

#### Backup tile

The backup tile: size, rows, and the result of the last verified restore check.

<img src="docs/screenshots/03-backup.png" width="900" alt="Backup tile">

#### Maple Watch page

The Maple Watch page with the shared screen preview (a demo picture here).

<img src="docs/screenshots/03-maple-watch.png" width="456" alt="Maple Watch page">

#### Wiki: buffs

Buffs with durations and sources.

<img src="docs/screenshots/04-buffs.png" width="900" alt="Wiki: buffs">

#### Wiki: crates

Cash crates with their contents and odds.

<img src="docs/screenshots/05-crates.png" width="900" alt="Wiki: crates">

#### Nexon game version and maintenance

The game version and maintenance notices the hub reads from the official site.

<img src="docs/screenshots/06-nexon-version.png" width="900" alt="Nexon game version and maintenance">

#### Maple Watch: buffs in a preset

Buff timers of one preset, with recast alerts.

<img src="docs/screenshots/07-maple-watch-buffs.png" width="531" alt="Maple Watch: buffs in a preset">

#### Maple Watch: HP, MP and EXP

HP, MP and EXP read from the shared game screen, with the overlay design options.

<img src="docs/screenshots/08-maple-watch-vitals.png" width="900" alt="Maple Watch: HP, MP and EXP">

#### Maple Watch: rules

Alert and key rules, each with its own limits.

<img src="docs/screenshots/09-maple-watch-rules.png" width="900" alt="Maple Watch: rules">

#### Data page: what is missing

The list of items the hub still needs data for.

<img src="docs/screenshots/11-data-missing.png" width="900" alt="Data page: what is missing">

#### Data page: scan a custom set

Choosing a custom set of items to scan.

<img src="docs/screenshots/12-data-scan.png" width="900" alt="Data page: scan a custom set">

#### Light theme

The Wiki in the light theme.

<img src="docs/screenshots/99-light.png" width="900" alt="Light theme">

Dark theme, transparent PNG, one isolated element, rounded corners, tight crop; one light-theme shot per repo.

## Features

### Wiki
- Browse every item, parameter, price, sale, buff, crate and reference page.
- NPC shops with a Citizenship / Regular filter and an Area (town) filter.
- Items that share a name keep their own stats, so each one shows the right numbers.
- Game version and maintenance timeline from Nexon posts, with times in your own time zone.

### Data page
- Coverage per kind of item and source, with how long ago each was last seen.
- A scan builder to pick a custom set of items to read.
- Shows what the hub is still missing.

### Maple Watch
- One page for the buff reader, the HP, MP and EXP reader, rules and the map clock.
- Reads only the game window you choose to share, then turns it into recast alerts.
- Rules alert below a percent or value; key presses are off by default behind a stop switch.

### Backup and settings
- A backup tile and a one-file export of the database, with anything secret-looking removed.
- Your settings are saved per app and profile, and the newest copy wins.

### Game maths
- Scroll value and routes, Sin damage and gear search, inflation, EXP, growth and kill odds, all worked out on the server.

<!-- credits:begin -->

## Thanks and credits

MapleStory and all its art, sprites, icons and game data are by Nexon (originally Wizet). The game art and data used here were extracted from the MapleStory Classic client at `C:/Nexon/Library/maplestorycw` (client version 779, extracted 13 Dec 2026), with our own extractor, `msclassic/apps/hub/tools/wz` (a PKG1 `.wz` reader and an encrypted `.ms` pack reader; `ms-file.mjs` is ported from [WzComparerR2](https://github.com/Kagamia/WzComparerR2), MIT), by or1n. Used non-commercially; all rights belong to Nexon.

Open source, and no credit is taken for any dataset. What the game client does not hold comes from players' sites, which belong to their makers. The hub reads: prices, listings and sold lists from [cozy.markets](https://cozy.markets/), [meso.watch](https://meso.watch/) and [meowdb](https://meowdb.com/msclassic); worn counts from [ClassicRank](https://classicrank.com/); game ids from [kerning.gg](https://kerning.gg/) and [msclassicfashion.com](https://msclassicfashion.com/); fashion and crate data from [msclassicfashion.com](https://msclassicfashion.com/); the Meso price from [g2g.com](https://www.g2g.com/); patch notes from [nexon.com](https://www.nexon.com/maplestory/); skills from [meowdb](https://meowdb.com/msclassic). Thank you.
<!-- credits:end -->

> The local database, API, Wiki web app and game data for everything MapleStory Classic: items by category, parameters, prices, listings, sales, buffs, NPC shops, formulas and guides.

Part of [or1n's web apps](https://github.com/or1n/or1ns-web-apps) · repo `or1ns-web-msclassic-hub` · app, database and data in one place

## What it holds
- **Back end** (`server.mjs`, `routes-*.mjs`, `lib/`): SQLite database (`node:sqlite`), the API for the apps and the Chrome extension, parsers for meowdb item cards and filing routes for the data the extension posts (prices, sold lists, crafting, NPC shops, the all-items index, fashion).
- **Front end** (`web/`, served at `/hub/`): the Wiki, to browse every item, parameter, price, sale, buff and reference page.
- **Maple Watch** (`web/maple-watch.html`): one page for the buff reader, the HP / MP / EXP reader, rules and the map clock. One screen share (the Buffs reader owns the picker, `js/watch-bus.mjs` hands the stream to the others), one settings record per profile (`formulas/watch-settings.mjs`, key `msclassic.maplewatch.v1.<profile>`, synced by `central-store.mjs`). Rules (`formulas/watch-rules.mjs`) alert below a percent or value; key presses are OFF by default behind a stop switch and are not sent yet (MWatch has no send-key command). Map names are corrected against `data/game/maps.json` (`formulas/map-name.mjs`); seconds per map go to `/api/watch/map-time` (`routes-trackers.mjs`, migration m22). `timers.html` and `vitals.html` only redirect here.
- **Game data** (`data/`): market scans, reference datasets (`data/reference/*.json`: crafting, NPC shops, fashion, looks, crates), item knowledge, catalog, rules. Not included: databases, saved profiles and holdings. The hub saves no page captures.
- **Game formulas** (`formulas/`): combat, EXP, growth, spawn and pet maths with tests, used by the apps through `/formulas/`.

## Run
`node server.mjs` (or `Start MSClassic Hub.cmd`), then open http://127.0.0.1:8770/hub/

## Built with
Node 26 and Node built-ins only on the server (`node:http`, `node:sqlite`, `node:crypto`, no npm packages), vanilla JavaScript drawn with lit-html on the shared UI.
- **Database**: `node:sqlite` with additive, numbered migrations (`lib/db-schema.mjs`; a fresh database must match `lib/schema.snapshot.txt`, so an unintended schema change fails a test). Rows are only added or collapsed on exact copies; nothing is dropped by a migration.
- **Fast answers**: heavy GET routes are memoised in `lib/memo.mjs` (ETag, 304, rebuilt when new rows land) and warmed at start (`warmMarket`, reference entry), then served brotli-compressed once per answer by `shared/node/http.mjs`.
- **Direct ingest, declared shapes**: every extension POST is checked against `lib/ingest-shapes.mjs` (field types, max rows, max bytes) before its route runs; filing code is in `lib/direct-ingest.mjs`, `ingest-mesowatch.mjs`, `megaphone-feed.mjs`, `meowdb-market.mjs`.
- **What the hub needs / has**: `GET /api/need` (`lib/need.mjs`, one rule table) lets readers skip STATIC data the game extract or the hub holds; market data is never skipped, `&marks=1` gives per-item watermarks so the extension sends only newer rows.
- **Game data**: our own extract is the truth for names, stats and icons; version and maintenance timeline come from Nexon posts (`lib/game-version.mjs`, `lib/maintenance.mjs`); sites' unmatched names go through a triage store (`ignored-items.json`, `name-aliases.json`).
- **Tests**: `node --test` files sit next to the code in `lib/` and `formulas/`; the whole suite runs with `node scripts/check.mjs` from `web-apps`.
- **Security**: server-side only data and maths, no `SELECT *`, paged and capped lists, write guard plus local write token and per-device extension tokens (`lib/ext-token.mjs`).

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
| meowdb price answers | `POST /api/meowdb/api-capture` `{ url, json, name?, world? }` (history or market summary) | database `daily_prices` and `meowdb_market`; shown on the item page (`meowdb_market`) |
| meso.watch sold lists | `POST /api/mesowatch/sold` | database `sales` |
| meso.watch world list | `POST /api/mesowatch/list` `{ world?, rows: [{ id: "basil:<game id>", name, category, price, p25, p75, low, high, trend, sold, askMedian, asks, sellThrough, lastSold, listingShops, lowData, history: [{ date, median, low, high, sold }] }] }` (max 5000 rows; ids are matched to items by game id, unmatched are counted, never guessed) | database `mesowatch_market` (latest row per item and world) and `daily_prices` (source `mesowatch`); item page field `mesowatch_market` |
| kerning.gg megaphone feed | `POST /api/megaphone/feed` `{ world?, rows: [{ name, level, stat_line, side: SELLING\|BUYING, price, vs_recent, seller, shouted_at (ISO), world }] }` (max 300 rows per post; de-duplicated on world, name, seller, price, shouted_at) | database `megaphone_feed`; the 7-day medians stay on `POST /api/megaphone` |
| cozy.markets public item list | the extension pages `/api/items` itself and posts `POST /api/price-points` (source `cozy.markets`) | as before |
| Nexon posts, megaphone, meso prices, cozy sales and prices | their existing routes (`/api/nexon/post`, `/api/megaphone`, `/api/meso-prices`, `/api/sales`, `/api/price-points`) | as before |

The write routes `POST /api/crafting`, `/api/npc-shops`, `/api/looks-available`, `/api/item-index` and `/api/fashion` were removed (December 2026): nothing in the apps, scripts, tests or the extension posted to them. Their data is filed by the direct readers through `lib/direct-ingest.mjs`; the GET routes stay.

### Ingest rules (audit fixes)
- **Settings per app and profile.** `GET/PUT /api/prefs/doc/:app?profile=default` (`routes-prefs.mjs`, `lib/prefs-doc.mjs`) stores one versioned JSON document for `sin-builder`, `scroll-lab` and `market` in the same preference store as the theme (key `doc.<profile>.<app>`; at most 512 KB). GET answers with an ETag (304 when unchanged). A PUT older than the stored document is refused with 409 and the stored copy, so the newest `updated_at` wins. The old `sinState` and `labState` values are served as the first document. The page side is `shared/js/app-prefs.mjs`: localStorage paints first and works offline, the hub is reconciled after, and writes go 700 ms after the last change. There is no sign-in yet, so the profile is a label the page sends.
- **Backup export.** `GET /api/export` (this PC only, same origin only, one at a time) makes a consistent snapshot with `VACUUM INTO` (`lib/backup.mjs` machinery), removes anything secret-looking (tables or columns named token, secret, password, credential, cookie, session, api key), and streams one `.mscx` file: a JSON manifest line (schema version, row counts, SHA-256, bytes) followed by the SQLite database. The size cap is `MSC_EXPORT_MAX` (default 2 GB). The newest two files stay in `data/exports/` (not in git). `POST /api/export/verify` re-checks the last file (hash, size, `integrity_check`, `foreign_key_check`, counts), and the Data health page of the Wiki shows last backup time, size, a Download button and the Verify result. Tests: `lib/export.test.mjs`.
- Every extension POST is shape-checked before its route runs (`lib/ingest-shapes.mjs`). New: `/api/item-stats` (max 2000 items), `/api/prefs` (value at most 2 MB, key from a fixed list), `/api/jobs`, `/api/icons/resolve` (max 6000 ids), `/api/hub/gaps` (max 20000 ids, names, no_price).
- `POST /api/icons/meowdb-bulk` `{ icons: [{ id, data_base64 }] (max 40, each a PNG of 50 bytes to 64 KB, full 8-byte signature checked), miss?: [ids meowdb has no icon for] }` answers `{ saved, items, refused: [{ id, why }], missing }`. The single `/api/icons/meowdb/<id>` route also checks the full signature.
- Unmatched names (the "game files may be out of date" banner): names the sites list but the game files lack are sorted by the hub itself. Menu words and unnamed rows are "not-item"; when the game folder is unchanged since the last extract the rest are "not-in-game" (Global-only, removed or never released); only when the game changed since the extract do they stay "pending" and raise the banner. Name keys ignore case, punctuation, (Alt)/(Test)/(M)/(F)/(REG)/(VIP) and "for Transformation", plus a short spelling list. Decisions live in `data/game/ignored-items.json` and `data/game/name-aliases.json` (additive, versioned JSON). `GET /api/game/triage` lists them; `POST /api/game/triage` takes `{ kind: "ignore" | "not_item" | "alias" | "undo", name, item_id? (a game id, for alias), reason? }`, is validated and logged, and `undo` removes only the decision.
- `price_points` is unique on source, item, time and every value (migrations m18/m19): only exact copies collapse; `countExactPricePointDuplicates(db)` counts them without deleting.
- `POST /api/price-points` for sites without our ids matches names through a cached name map (rebuilt when the items table changes, or after a minute) and answers `unmatched` plus the first 20 `unmatched_names`. Migration `m18-price-points-unique` collapses rows that share (source, item_id, captured_at), keeping the first, then adds a unique index; inserts are `INSERT OR IGNORE`, so posting the same read twice adds nothing. It runs at the next hub start (not run against live data by this change).
- `GET /api/scanned-items` is paged (`limit` default 500, at most 5000; `offset` or `cursor`; answers `total`, `next_cursor`). `GET /api/catalog` is paged (default 5000, at most 20000 on this PC, 100 elsewhere).
- Known gap: `writeRefusal` (shared/node/http.mjs) lets a write with no Origin and no Sec-Fetch-Site through, and only the paths in `TOKEN_PATHS` (shared/node/write-token.mjs) need the local write token. Many legitimate callers send no Origin and no token (MWatch, scripts, suite proxies, e2e), so requiring the token for every write would break them. It stays as is until each of those sends X-MSC-Token; the extension writes are covered by their device token (X-Hub-Token).

Each file is written atomically (temp file, then rename). `data/reference/<site>/pages/` holds readable pages that were saved earlier; they are served by `/api/reference` and read by the crate index, but nothing writes new ones.
**One-time hand-over:** at its first start after this change the hub files what the old saved folders held (meso.watch sold lists into `sales`, the saved meowdb price answers into `daily_prices` and `meowdb_market`) and logs a `[legacy-import]` line. The marker `legacy-capture-import` in `data/boot-jobs.json` then says the capture folders and `data/research/meowdb-api` can be deleted; the import code (`ingestMesoWatch`, `importMeowdbApiFolder`) can go with them.

## Staying in place

Edits (add, change, remove, reload) are wrapped in `keepPosition` from `shared/js/keep-position.mjs`, so the row or box you worked on stays at the same spot in the window: no scroll jump, focus and caret kept. See `shared/UI-DATABASE.md`.

## What the hub still needs (December 2026)
`GET /api/need?site=cozy.markets|meso.watch|meowdb.com|kerning.gg|g2g|classicrank|nexon` tells a site reader what to read and what to skip. The answer is memoised (20 s, rebuilt sooner when new price, sale, megaphone or meso rows land), carries an ETag (304 when unchanged) and `?since=<stamp>` returns `{ same: true }` for callers that cannot send headers.
Body: `have` (`[count, newest]` per dataset, also for market datasets), `need` and `fresh` (static datasets only: cards, icons, places, nexon posts; short arrays, at most 2000 per dataset), `more` (next cursor per dataset, page with `&ds=&after=`), `fresh_until` (seconds a caller may keep a static answer), `covered`. **Market datasets (`prices`, `sales`, megaphone, meso, worn) have no `fresh` or `need` list and no `fresh_until`**: the extension always reads them.
Rules (one table, `lib/need.mjs`): names, stats, level, type, requirements, shops, scrolls, skills and mobs come from the game extract and are never listed. Static needs: meowdb cards (drop rates are only on the card) for items with a meowdb id and no card, icons that neither `data/icons/game` nor `data/icons/meowdb` hold, `places` (only items with no game id and no category). Other datasets give `have` only.
`GET /api/need?site=..&marks=1&ds=prices|sales|listings|snapshots|history|meso|megaphone[&after=<id>]` returns `{ marks: [[id, newest time, newest signature | null]], more }`, at most 2000 per page, memoised 10 s, one indexed grouped query per dataset, no migration. Ids are the ones the site page knows: cozy.markets hub item ids, meso.watch game ids, meowdb.com meowdb ids, megaphone world names. `sales` carries the newest sale signature (`sold_at|price|shop|channel|room` for cozy, `mw:...` for meso.watch), so a list without times can be read up to the last row read. Constants (also in the extension): `AVG_REFRESH_S = 3600` (average-type prices are re-sent only when the newest is at least that old), `OVERLAP_DAYS = 2`, `OVERLAP_HOURS = 2`. Duplicate protection stays here: `price_points` exact-duplicate unique index, `sales` signatures, `INSERT OR IGNORE` for megaphone rows, `INSERT OR REPLACE` on `daily_prices (item_id, day, source)` so an overlapping history read replaces the older day (a day that was incomplete is corrected, never duplicated). `POST /api/mesowatch/list` accepts a row with `noAvg: true` and no price: only the live fields and history days are updated and the average fields and their read time stay (`lib/history-merge.test.mjs`).
Example: `{"site":"meowdb.com","have":{"cards":[812,"2026-12-18T10:00:00Z"],"icons":[640,null]},"need":{"cards":[[1002000,41,"Coke Earrings"]],"icons":[[77,"1002000"]]},"fresh":{"cards":[1002001]},"more":{},"fresh_until":{"cards":3600,"icons":3600},"stamp":"abc"}`.

## Game version and maintenance (December 2026)
`GET /api/game/version` says which game version our own extract is, what the newest update post is, and whether the two agree (`up_to_date` true, false, or null with a plain `reason`).
- Extract facts (kept in `data/game/version.json`, versioned JSON, rebuilt at hub start and when `/api/nexon/post` saves a changed post): the launcher build id and manifest hash from the game's `patchdata` folder, when that patch was installed, the WZ version, and the extract date. The game files carry no `v.3.1.0` text, so the extract's version is inferred (newest version a maintenance post states that ended before the extract date) and marked as inferred.
- Maintenance: every `news` maintenance post by post id (`lib/maintenance.mjs`), scheduled or unscheduled, with the start and end read from the post's Pacific-time text and stored as UTC next to the original wording. A time that cannot be read stays null. The "[Updated ... at ...]" line gives the real finish; if its zone label disagrees with the date (a December post saying PDT) it is kept as written and flagged `actual_end_zone_doubt`.
- The answer is memoised (`lib/memo.mjs`, ETag, 60 s) and shown on the Wiki Nexon page as "Game version and maintenance", with times in your own time zone.

**Read-speed settings.** Every connection also gets a 64 MB page cache (`cache_size`), up to 256 MB read through memory mapping (`mmap_size`) and a WAL file that shrinks back to 64 MB after a checkpoint (`journal_size_limit`). `synchronous` stays `FULL`: a power cut loses nothing that was acknowledged.

**Per-source poll state (`lib/source-state.mjs`, table `source_state`, migration m20).** `GET /api/source-state?source=cozy.markets` returns the stored validators (`etag`, `last_modified`), `next_ok_at`, counts and `ok_now`; `POST /api/source-state` `{ source, status 200|304|429|other, etag?, last_modified?, changed?, retry_after_s? }` records one poll and returns the new state. The interval adapts to the measured change rate with one pure function (`nextInterval`): it starts at 30 min, halves after a poll that found changes (floor 5 min), grows by half after one that found none (ceiling 2 h), doubles on 429/503, and `Retry-After` pushes `next_ok_at` out (capped at 6 h). It only schedules WHEN to poll; market data is still always read when a poll runs.

## Maple Watch (vitals, buff watch and MWatch in one)

Maple Watch is one page in the Wiki (`web/maple-watch.html`) that merged the old buff watch and the vitals overlay. It reads only the picture of the game window you choose to share: buff icons and their shade, the countdown digits (learned from recordings, templates in `data/game/countdown-digits.json`), and HP, MP and EXP. Rules turn that into recast alerts. **MWatch** (the Windows companion, C# and WinUI 3, in the umbrella repo under `msclassic/apps/buff-watch`) adds what a browser cannot do: a click-through overlay over the game, a start key through Raw Input, recording controls and a tray icon. MWatch never opens, hooks or sends input to the game and talks only to this hub on 127.0.0.1.

![Maple Watch: vitals, buffs and MWatch](docs/diagrams/maple-watch.svg)

## How the maths is calculated

All numbers are worked out on the server, in plain Node (`node:http`, `node:sqlite`, `node:crypto`), with no Python and no packages. The maths lives in pure modules under `formulas/` (no DOM, no I/O, same inputs give the same outputs), each with a `node:test` file next to it: scroll value and routes (`formulas/scroll/engine.mjs`), Sin damage and the gear optimiser (`formulas/sin/`), inflation and the market model (`inflation.mjs`, `market-model.mjs`), kill odds and EXP. `lib/` reads the database and calls those modules, `routes-*.mjs` returns only declared fields, paged and capped, and answers are memoised with a content-hash ETag. Apps import the modules they need from `/formulas/...` only to draw the Math and logic panel; the answer itself always comes from the server.

![Ingest flow into the hub](docs/diagrams/ingest-flow.svg)
