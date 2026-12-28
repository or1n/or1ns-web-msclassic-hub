# MSClassic Hub

**The local server, database and Wiki behind the MapleStory Classic tools**

![Node 26](https://img.shields.io/badge/Node_26-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white) ![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white) ![lit-html](https://img.shields.io/badge/lit--html-324FFF?style=flat-square&logo=lit&logoColor=white) [![Apache 2.0](https://img.shields.io/badge/licence-Apache_2.0-blue?style=flat-square)](LICENSE)

[What it does](#what-it-does) · [Features](#features) · [How it is built](#how-it-is-built) · [Run](#run) · [Security](#security) · [Credits](#credits-and-licence)

<img src="docs/screenshots/wiki.png" width="900" alt="MSClassic Hub">

## What it does

- Holds one record per game item: prices, sales, listings, shops, drops, quests and crafting.
- Serves every MSClassic app and does all the game maths.
- Is the Wiki and the data page for what it holds.

Screenshots use public game data; personal data is covered; dark theme.

### More screenshots

Wide screens: the same page at 2560 and 3840 wide.

<img src="docs/screenshots/wiki-2560.png" width="900" alt="MSClassic Hub">

<img src="docs/screenshots/wiki-3840.png" width="900" alt="MSClassic Hub">

Data page: what the hub holds and what is still missing, with the scan builder.

<img src="docs/screenshots/data.png" width="900" alt="MSClassic Hub">

Game page: the game's own numbers and references.

<img src="docs/screenshots/game.png" width="900" alt="MSClassic Hub">

Algorithms: the maths the apps call, listed by name.

<img src="docs/screenshots/algorithms.png" width="900" alt="MSClassic Hub">

## Features

| Feature | What you get |
| --- | --- |
| **Wiki: every item, price, buff and crate** | Browse every item, parameter, price, sale, buff, crate and reference page. Items that share a name keep their own stats; NPC shops filter by Citizenship and Area. |
| **Data page: what the hub holds** | What is missing, so you know what to scan next. A scan builder to pick a custom set of items to read. Where each source stands: rows and how long ago it was last seen. Coverage per kind of item and per dataset. |
| **Formulas** | `/wiki/formulas.html` shows the OSMS Data Explorer formulas (CC BY 4.0) with inputs you can change; the hub works each result. None is confirmed in game yet. |
| **Wiki data: game areas** | `/wiki/wiki-data.html` has paged, searchable sections for spawn positions, weapon reach, skill hit areas and hair, face and skin records. |
| **Game version and maintenance** | The Nexon timeline: game version and maintenance posts, with times in your own time zone. |
| **Maple Watch** | The buff, HP, MP, EXP and map page lives in its own folder, [`maple-watch`](https://github.com/or1n/or1ns-web-msclassic-maple-watch); the hub serves it at `/maple-watch/` and keeps its data. |
| **Game maths: the algorithms list** | Scroll value and routes, Sin damage and gear search, inflation, EXP, growth and kill odds, all worked out on the server. This page lists them by app. |
| **Item page: one item, every source** | `/wiki/item.html?id=<hub id>` (or `?name=`) shows one item with its icon, requirements, NPC price, stats with the source of each field, where it drops, a daily price history, deals and the identity and lineage per site. |
| **Jobs: queued extension work** | The hub stores a job (equip database, scroll data, NX snapshot), opens the site, and the extension in that tab runs it and reports done, total, percentage and time left. |
| **Captures: what the hub refused** | The newest 200 extension bodies that failed the hub's shape check, shown as text only, with the field that failed. It is how a changed site page is found early. |
| **Maple UI kit** | The gallery lists every shared MapleStory-style part (scale, buttons, tabs, window, gauge, controls, digits, scrollbar) at any scale, drawn sharp with nearest-neighbour scaling from the game's own pieces. |
| **Coding methods in this repo** | Node 26 built-ins only (`node:http`, `node:sqlite`, `node:crypto`), memoised ETag endpoints with stale-while-revalidate rebuilds in workers, direct-ingest shape checks, all maths on the server, lit-html under Trusted Types. |
| **Backup and settings** | A backup tile and a one-file export of the database, with anything secret-looking removed. Settings are saved per app and profile, and the newest copy wins. |

### Feature screenshots

**Wiki: every item, price, buff and crate**

<img src="docs/screenshots/f1-wiki-items.png" width="639" alt="Wiki: every item, price, buff and crate">

**Data page: what the hub holds**

<img src="docs/screenshots/f2-data-missing.png" width="639" alt="Data page: what the hub holds">

**Data page: what the hub holds**

<img src="docs/screenshots/f3-data-scan.png" width="639" alt="Data page: what the hub holds">

**Data page: what the hub holds**

<img src="docs/screenshots/f4-data-sources.png" width="639" alt="Data page: what the hub holds">

**Data page: what the hub holds**

<img src="docs/screenshots/f5-data-datasets.png" width="639" alt="Data page: what the hub holds">

**Game version and maintenance**

<img src="docs/screenshots/f6-nexon-version.png" width="639" alt="Game version and maintenance">

**Game maths: the algorithms list**

<img src="docs/screenshots/f7-algorithms.png" width="639" alt="Game maths: the algorithms list">

**Item page: one item, every source**

<img src="docs/screenshots/f14-item-page.png" width="900" alt="Item page: one item, every source">

**Jobs: queued extension work**

<img src="docs/screenshots/f15-jobs.png" width="900" alt="Jobs: queued extension work">

**Captures: what the hub refused**

<img src="docs/screenshots/f16-captures.png" width="900" alt="Captures: what the hub refused">

**Maple UI kit**

<img src="docs/screenshots/f17-maple-ui-kit.png" width="450" alt="Maple UI kit">

## How it is built

<img src="docs/diagrams/hub-layers.svg" width="900" alt="MSClassic hub layers: routes, library, formulas and the database">

| Layer | How |
| --- | --- |
| **Front end** | Plain ES modules drawn with lit-html; Trusted Types and a strict Content-Security-Policy; styling from the shared library only; pixel theme |
| **Back end** | local `node:http`; a worker thread for export and backup; Server-Sent Events for live updates |
| **Data** | `node:sqlite` in WAL mode, schema migrations by version, bound parameters, never `SELECT *`; one item id across every source; item facts from the game files, meowdb only for drop tables and price history |
| **Speed** | Fingerprinted files cached for a year, ETag revalidation (304), gzip and brotli; heavy answers memoised with content-hash ETags |
| **Safety** | Shared server guard: security headers, cross-site write check, rate limit with timed blocks; captured data is treated as hostile and unmatched rows wait in a queue |
| **Backup** | `VACUUM INTO` in a worker, an integrity check and a restore check, one-file export |
| **Quality** | `node:test` files next to the code; type check, lint, raw-HTML and secret scan before every release |

### Tray

`MSClassicTray` (shared/tray) starts the hub, restarts it when it crashes or is killed (waits 2 to 30 s between quick failures), restarts it on a file change, and adopts a hub started by hand. Details: `shared/tray/README.md`.

### Game data

`tools/wz` writes the client's items, mobs, NPCs, quests, skills and maps to `data/game/*.json` (also `looks.json`: hair, face, skin and coupon pools, served by `/api/looks-catalog` and `/api/looks-available`; `life.json`: mob and NPC positions per map; `reach.json`: weapon hit boxes; `hitareas.json`: monster and item skill rows, with boxes where the client has them, both from `tools/wz/extract-areas.mjs`); `lib/game-import.mjs` imports them, the last four into `game_spawns`, `game_weapon_reach`, `game_hit_areas` and `game_looks`. The separate, independently-releasable `msclassic/apps/wz-lab` can add what `tools/wz` does not produce (footholds, full monster attack geometry, reactors, mounts, morphs, sounds, crafting/shop/string tables) with `node cli.mjs hub --out <this hub>/data/game`: it writes its own file names only (never `items.json`/`mobs.json`/etc, which stay `tools/wz`'s), and `game-import.mjs` reads them as optional extras — merged additively into `game_mobs` for attacks, upserted per id into new tables for the rest, so a partial wz-lab run can only add rows, never drop ones an earlier run wrote. The hub never runs or imports wz-lab's code, only reads the JSON it leaves on disk.

The character preview (`/api/avatar/look`, `/api/avatar/part/<id>`, `/api/avatar/looks`) is drawn here from the same files, with no other website: `node tools/wz/extract-sprites.mjs --only=character,items` writes the body, head, hair, face and equip pictures with their joint points and layer order to `data/sprites` and `data/game/sprites.json`, and `lib/avatar.mjs` puts them together. Run it again after a game update.

## Run

Needs **Node 26** and the [web apps checkout](https://github.com/or1n/or1ns-web-apps) with its submodules.

Start the hub, then open `http://localhost:<port>/wiki/`:

```powershell
node msclassic/apps/hub/server.mjs
```

## Security

Loopback only. The database, captures and profiles are private and git-ignored.

Report a problem privately through this repository's GitHub security advisories.

## Related

**MSClassic suite:** [Sin Builder](https://github.com/or1n/or1ns-web-msclassic-sin-builder) · [Scroll Lab](https://github.com/or1n/or1ns-web-msclassic-scroll-lab) · [Market](https://github.com/or1n/or1ns-web-msclassic-market) · [NX Portfolio](https://github.com/or1n/or1ns-web-msclassic-nx-portfolio) · [Maple Watch](https://github.com/or1n/or1ns-web-msclassic-maple-watch) · [MWatch](https://github.com/or1n/or1ns-web-msclassic-mwatch) · [Chrome extension](https://github.com/or1n/or1ns-web-msclassic-market-chromium-extension) · [Tray](https://github.com/or1n/or1ns-web-msclassic-tray)

[All repositories](https://github.com/or1n/or1ns-web-apps) · [Shared UI library](https://github.com/or1n/or1ns-web-shared)

## Credits and licence

MapleStory and its art, sprites, icons and game data are by **Nexon** (originally Wizet). Used non-commercially, as a fan project not affiliated with or endorsed by Nexon.

Community data comes from [cozy.markets](https://cozy.markets/), [meso.watch](https://meso.watch/), [meowdb](https://meowdb.com/msclassic), [kerning.gg](https://kerning.gg/), [ClassicRank](https://classicrank.com/), [msclassicfashion.com](https://msclassicfashion.com/), [g2g.com](https://www.g2g.com/), [nexon.com](https://www.nexon.com/maplestory/), [maplestory.io](https://maplestory.io/), [henesys.gg](https://henesys.gg/) and belongs to its makers. Thank you.

Code and design by or1n, under the [Apache License 2.0](LICENSE) ([NOTICE](NOTICE)). Third-party material is listed in [CREDITS.md](CREDITS.md) and keeps its own terms.

<!-- shared:begin -->
> [!NOTE]
> **How this is made.** I'm a software developer (or1n). I build and learn in the open and use AI coding assistants, mainly Claude (Anthropic), to draft, review and explain code. I design, test and decide every change myself.
<!-- shared:end -->
