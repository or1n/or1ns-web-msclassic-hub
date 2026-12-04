# MSClassic Hub (Wiki)

> The local database and API for everything MapleStory Classic, and the Wiki web app to browse it: items by category, parameters, prices, listings, sales, buffs, NPC shops, formulas and guides.

Part of [or1n's web hub](https://github.com/or1n/or1ns-web-hub) · repo `or1ns-web-hub-msclassic-hub` · app and database

## What it does

- SQLite database (`node:sqlite`) of items, stats per source, price points, listings, sales and market snapshots.
- Routes for the Chrome extension (captures), for the apps (items, equips, buffs, NPC shops, history) and for the Wiki (`/api/hub/tree|items|item/:id`).
- Parsers: meowdb item cards, NPC shops, the all-items index, readable reference pages from saved captures, meso.watch sold lists.
- The Wiki web app in `web/` (served at `/hub/`), plus the apps' static files (`/sin-builder/`, `/scroll-lab/`, `/shared/`, `/data/`).

## Run

`node server.mjs` (or `Start MSClassic Hub.cmd`), then open http://127.0.0.1:8770/hub/

## Built with

Node.js 22+, SQLite, vanilla JavaScript front end on the shared UI.

## Related repos

| Repo | Relation |
| --- | --- |
| [or1ns-web-hub](https://github.com/or1n/or1ns-web-hub) | umbrella: links every repo as a submodule |
| [or1ns-web-hub-shared](https://github.com/or1n/or1ns-web-hub-shared) | used by this repo |
| [or1ns-web-hub-msclassic-data](https://github.com/or1n/or1ns-web-hub-msclassic-data) | used by this repo |
| [or1ns-web-hub-msclassic-sin-builder](https://github.com/or1n/or1ns-web-hub-msclassic-sin-builder) | uses this repo |
| [or1ns-web-hub-msclassic-scroll-lab](https://github.com/or1n/or1ns-web-hub-msclassic-scroll-lab) | uses this repo |
| [or1ns-web-hub-msclassic-nx-portfolio](https://github.com/or1n/or1ns-web-hub-msclassic-nx-portfolio) | uses this repo |
| [or1ns-web-hub-msclassic-market-extension](https://github.com/or1n/or1ns-web-hub-msclassic-market-extension) | uses this repo |

## Data and privacy

This repo holds methods (code, algorithms, parsers, tests) and game data. Personal data (saved profiles, holdings, databases, raw captures of other sites) stays on the PC and is never committed.

## Saving changes

From the umbrella repo: `node scripts/sync.mjs "what changed"` checks only the changed files, runs the tests (`node --test tests`), refuses private-looking files, commits and pushes.
