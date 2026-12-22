# MSClassic Hub (or1ns-web-msclassic-hub): database, API, Wiki and game data

**The local server, database and Wiki behind the MapleStory Classic tools**

<!-- shared:begin -->
> **How this is made.** I'm a software developer (or1n). I build and learn in the open and use AI coding assistants, mainly Claude (Anthropic), to draft, review and explain code. I design, test and decide every change myself. This is stated openly.
<!-- shared:end -->

<!-- credits:begin -->
## Thanks and credits

MapleStory and all its art, sprites, icons and game data are by Nexon (originally Wizet). The game art and data used here were extracted from the MapleStory Classic client at `C:/Nexon/Library/maplestorycw` (client version 779, extracted 13 Dec 2026), with our own extractor, `msclassic/apps/hub/tools/wz` (a PKG1 `.wz` reader and an encrypted `.ms` pack reader; `ms-file.mjs` is ported from [WzComparerR2](https://github.com/Kagamia/WzComparerR2), MIT), by or1n. Used non-commercially; all rights belong to Nexon.

Open source, and no credit is taken for any dataset. Only what the game client does not hold comes from players' sites, which belong to their makers: prices, price history, sold lists, player-gathered drops and formulas from [cozy.markets](https://cozy.markets/), [meso.watch](https://meso.watch/), [meowdb](https://meowdb.com/msclassic), [ClassicRank](https://classicrank.com/), [g2g.com](https://www.g2g.com/) and [henesys.gg](https://henesys.gg/) (a guide used in the Sin workbook). Thank you.
<!-- credits:end -->

<!-- showcase:begin -->

[![Open repo](https://img.shields.io/badge/Open%20repo-or1ns--web--msclassic--hub-2ea043?style=for-the-badge&logo=github)](https://github.com/or1n/or1ns-web-msclassic-hub)

**MSClassic:** [Hub (Wiki)](https://github.com/or1n/or1ns-web-msclassic-hub) · [Sin Builder](https://github.com/or1n/or1ns-web-msclassic-sin-builder) · [Scroll Lab](https://github.com/or1n/or1ns-web-msclassic-scroll-lab) · [Market](https://github.com/or1n/or1ns-web-msclassic-market) · [NX Portfolio](https://github.com/or1n/or1ns-web-msclassic-nx-portfolio) · [Chrome extension](https://github.com/or1n/or1ns-web-msclassic-market-chromium-extension) · [Tray](https://github.com/or1n/or1ns-web-msclassic-tray)  
**Personal:** [Planner](https://github.com/or1n/or1ns-web-personal-planner) · [Resume Builder](https://github.com/or1n/or1ns-web-personal-resume) · [Invoices](https://github.com/or1n/or1ns-web-personal-invoices) · [Expense Splitter](https://github.com/or1n/or1ns-web-personal-splitter) · [App Inventory](https://github.com/or1n/or1ns-web-personal-app-inventory) · [Tray](https://github.com/or1n/or1ns-web-personal-tray)  
**Monoframe:** [Monoframe site](https://github.com/or1n/or1ns-web-monoframe)  
**Shared base:** [Shared UI/UX library](https://github.com/or1n/or1ns-web-shared)

**Theme.** The pixel-art MapleStory style, used only by the MapleStory Classic web apps, MWatch and the Chrome extension. It has a pixel loading bar with percent and time left.

### How the hub is layered

- **Start-up and loading.** Every wait shows what is read, the percent and the time left. Static game data (names, icons, lists) is kept in the shared cache with a version and refreshed in the background; prices, listings and your own data are never cached. A failed start shows an error banner with Retry. Every Wiki tab and the Maple Watch map list open with a progress line and an error banner with Retry.

![How the hub is layered](docs/diagrams/hub-layers.svg)
### How the data is linked
![Hub data model](docs/diagrams/data-model.svg)
Every app reads from the hub; the hub holds one record per game item id. The game files lead, the Chrome extension adds what the sites know (prices, sales, listings, cards, wear) and keeps each source's tag. An item knows where it comes from (`obtain`: NPC shops and prices, monster drops, quest rewards, crafting) and the same sale or listing seen on two sites is stored once. Rules: `shared/UI-RULES.md` section 11.


![MSClassic Hub: the Wiki](docs/screenshots/00-app.png)

The hub is the one server behind every MSClassic app: it owns the database, the API and the game maths, and its own pages are the Wiki, the Data page, the Nexon page, Maple Watch and the algorithms list. Each feature below says what it shows and which apps use it.

**Stack.** Back end: Node 26 with `node:http` and `node:sqlite`, a worker thread for export and backup, Server-Sent Events for live updates. Front end: ES modules with lit-html and the shared pixel UI library; the maths lives in `formulas/` on the server.

## Screenshots

Dark theme, menu on the left, 1440 x 900. Personal data is covered with black boxes.

Wiki: every item, price and buff in one searchable table.

<img src="docs/screenshots/wiki.png" width="900" alt="Wiki">

Wide screens: the same page at 2560 and 3840 wide.

<img src="docs/screenshots/wiki-2560.png" width="900" alt="Wiki at 2560 wide">

<img src="docs/screenshots/wiki-3840.png" width="900" alt="Wiki at 3840 wide">

Data page: what the hub holds and what is still missing, with the scan builder.

<img src="docs/screenshots/data.png" width="900" alt="Data page">

Game page: the game's own numbers and references.

<img src="docs/screenshots/game.png" width="900" alt="Game page">

Algorithms: the maths the apps call, listed by name.

<img src="docs/screenshots/algorithms.png" width="900" alt="Algorithms">

Maple Watch timers: presets, buffs and alert sounds.

<img src="docs/screenshots/timers.png" width="900" alt="Maple Watch timers">

Overlay: designing the recast alert that is drawn on the game window.

<img src="docs/screenshots/overlay.png" width="900" alt="Overlay">

## Features

### Wiki: every item, price, buff and crate
Browse every item, parameter, price, sale, buff, crate and reference page. Items that share a name keep their own stats; NPC shops filter by Citizenship and Area.
*Used by:* Sin Builder, Scroll Lab, Market and NX Portfolio read the same items and prices through the hub's API.

<img src="docs/screenshots/f1-wiki-items.png" width="900" alt="Wiki items">

### Data page: what the hub holds
What is missing, so you know what to scan next.

<img src="docs/screenshots/f2-data-missing.png" width="900" alt="What is missing">

A scan builder to pick a custom set of items to read.

<img src="docs/screenshots/f3-data-scan.png" width="900" alt="Scan a custom set">

Where each source stands: rows and how long ago it was last seen.

<img src="docs/screenshots/f4-data-sources.png" width="900" alt="Sources">

Coverage per kind of item and per dataset.

<img src="docs/screenshots/f5-data-datasets.png" width="900" alt="Every dataset">

*Used by:* the Chrome extension fills these datasets; every app shows the same freshness.

### Game version and maintenance
The Nexon timeline: game version and maintenance posts, with times in your own time zone.

<img src="docs/screenshots/f6-nexon-version.png" width="900" alt="Game version and maintenance">

### Maple Watch: tabs, one capture, sessions
The page captures the MapleStory window once and reads everything from that capture: HP, MP, EXP, buff icons and the map name (from the minimap panel at the top left). The areas are read every 100 ms off the main thread; only the preview picture is 1 fps. MWatch (Windows) only draws the overlay and sends keys.

![Maple Watch overview](docs/diagrams/maple-watch.svg)

- **Maple Watch tabs now:** Overlay (the one overlay: session bar, screen frame with the 1 a second game picture, auras with handles, "what was read" boxes, aura list and property editor for buffs, HP, MP, readout, map and session, watched area with anchor, parse rate and capture status; saved as the v3 document through `/api/overlay`, code in `web/js/overlay-*.mjs`), Preset (share, buff preset), Readers (HP/MP/EXP reader areas, rules, shortcuts, map) and Sessions. The older text below describes the tabs before this change.
- **Tabs:** Buffs (the buff reader, plus the buff alert layout: icon and key scale together, placed top, bottom, left, right or overlapping, with a chosen order, and the alert look: text, effects, parts, animation), Vitals (HP, MP and EXP areas, the HP and MP alerts with their own saved layout, rules, shortcuts and the map, in the same two-column grid as Buffs) and Sessions. Old links (#watch, #overlay, #alerts, #rules, #map, #design) still open the right tab. Buff alerts and HP/MP alerts share ONE alert design (`design` in `/api/overlay`; the old `hpmpDesign` is read as that one design and a different old one is kept under `legacy.hpmpDesign`), made with the editor `web/js/alert-layout.mjs` (a live, animated preview); MWatch draws it with the same renderer. `/api/overlay` also holds `parts` (buff alerts on/off) and `parseFps` (1 to 10, default 5): the Vitals tab card "Overlay parts and parse rate" switches buff alerts, HP alert, MP alert and the HP/MP/EXP readout (together or each on its own; `show` and `mode` in `/api/vitals/layout`), and sets how often the shared game window is read (HP/MP/EXP and buffs at the chosen rate, the map at most 2 a second). The page shows the measured cost (ms a read, share of one core) and lowers the rate, saying so, when a read is too slow. Pure code: `formulas/overlay-config.mjs`, `formulas/parse-rate.mjs`, `web/js/parse-rate-store.mjs`.
- **HP and MP alerts:** a threshold in percent, an icon chosen from every use item that restores HP or MP, and the key to press. The alert shows below the threshold and goes away on the first reading above it, like a re-cast buff (one shared detector, `formulas/watch-threshold.mjs`).
- **Training sessions:** map, time, EXP per hour and drops. Quick reset (Ctrl+Shift+R) and pause or resume (Ctrl+Shift+P, for AFK or repotting) work in the page and in MWatch. Meso tracking is a later step (roadmap M9).
- **Rules:** screen capture only, nothing injected, no game memory read; styling from `shared/design`.

### Maple Watch: buff reader, rules and map clock
Reads only the game window you choose to share and turns it into recast alerts. The watched area shows the buff icons it looks for.

<img src="docs/screenshots/f8-watched-area.png" width="456" alt="Watched area">

Presets hold the buffs you track.

<img src="docs/screenshots/f9-preset.png" width="456" alt="Preset">

Add buffs from the game's own list.

<img src="docs/screenshots/f10-add-buffs.png" width="456" alt="Add buffs">

Each buff in the preset, with its time and alert.

<img src="docs/screenshots/f11-buffs-in-preset.png" width="456" alt="Buffs in this preset">

Rules alert below a percent or value; key presses are off by default behind a stop switch.

<img src="docs/screenshots/f12-rules.png" width="900" alt="Rules">

The map clock.

<img src="docs/screenshots/f13-map.png" width="900" alt="Map">

*Used by:* the MWatch Windows app and the overlay use these presets and rules.

### Game maths: the algorithms list
Scroll value and routes, Sin damage and gear search, inflation, EXP, growth and kill odds, all worked out on the server. This page lists them by app.

<img src="docs/screenshots/f7-algorithms.png" width="900" alt="Algorithms by app">

*Used by:* Sin Builder, Scroll Lab and Market ask for results; the browser never holds the formulas.

### Item page: one item, every source
`/hub/item.html?id=<hub id>` (or `?name=`) shows one item with its icon, requirements, NPC price, stats with the source of each field, where it drops, a daily price history, deals and the identity and lineage per site. Market, Sin Builder and Scroll Lab link item names to it. Drop sources, history and deals come paged (`{ total, rows }`) and no seller or shop names are kept.

<img src="docs/screenshots/f14-item-page.png" width="900" alt="Item page for Elixir">

*Front end:* `web/js/item-page.mjs` draws it with lit-html; the link part is `shared/js/item-link.mjs`. *Back end:* `GET /api/item-page/:id` and `/api/item-page/find` (`lib/item-page.mjs`, `routes-sitedata.mjs`).

### Jobs: queued extension work
The hub stores a job (equip database, scroll data, NX snapshot), opens the site, and the extension in that tab runs it and reports done, total, percentage and time left. Failed jobs retry by themselves (30 s, 2 min, 10 min); Stop keeps what was read.

<img src="docs/screenshots/f15-jobs.png" width="900" alt="Jobs page: queue a job">

*Back end:* `/api/jobs/*` with the `job_meta` table; an open tab of the right site claims a due retry through `POST /api/jobs/next`.

### Captures: what the hub refused
The newest 200 extension bodies that failed the hub's shape check, shown as text only, with the field that failed. It is how a changed site page is found early.

<img src="docs/screenshots/f16-captures.png" width="900" alt="Captures page: refused bodies">

### Maple UI kit
The gallery lists every shared MapleStory-style part (scale, buttons, tabs, window, gauge, controls, digits, scrollbar) at any scale, drawn sharp with nearest-neighbour scaling from the game's own pieces.

<img src="docs/screenshots/f17-maple-ui-kit.png" width="900" alt="Maple UI kit gallery">

### Coding methods in this repo
Node 26 built-ins only (`node:http`, `node:sqlite`, `node:crypto`), memoised ETag endpoints with stale-while-revalidate rebuilds in workers, direct-ingest shape checks, all maths on the server, lit-html under Trusted Types. The security self-assessment (ASVS 5.0 L2) is in [`docs/SECURITY-REVIEW.md`](https://github.com/or1n/or1ns-web-apps/blob/main/docs/SECURITY-REVIEW.md) of the root repo.

### Backup and settings
A backup tile and a one-file export of the database, with anything secret-looking removed. Settings are saved per app and profile, and the newest copy wins.

The SQL layer follows [`docs/DATABASE-PRACTICE.md`](../../../docs/DATABASE-PRACTICE.md): WAL with `synchronous = NORMAL`, one write connection, `BEGIN IMMEDIATE` transactions with a busy retry, a `quick_check` at start and `PRAGMA optimize` on close, names built into SQL only through `lib/sql-ident.mjs`. Backups are `VACUUM INTO` copies that are integrity-checked: the newest 3 automatic snapshots and the backups of the last 3 migrations are kept (`lib/backup.mjs`, dry run with `planRetention`), and `node scripts/test-restore.mjs` proves a copy restores. The game import skips when the files and the importer version are unchanged.

## Rules for changes
Sections, front end, back end, database and safety follow [`shared/UI-RULES.md`](../../../shared/UI-RULES.md); this app's own rules are in its `AGENTS.md`.

## Tray
`MSClassicTray` (shared/tray) starts the hub, restarts it when it crashes or is killed (waits 2 to 30 s between quick failures), restarts it on a file change, and adopts a hub started by hand. Details: `shared/tray/README.md`.
