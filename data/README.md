# MSClassic game data

> MapleStory Classic game data shared by the apps: items and parameters, prices and history, formulas, guides, NPC shops.

Part of [or1n's web apps](https://github.com/or1n/or1ns-web-apps) · repo `or1ns-web-msclassic-hub` · data

## What it does

- `cozy-markets/`, `meso-watch/`: market scans and exports.
- `reference/`: readable pages built from captures (formulas, guides, NPC shops).
- `knowledge/`, `catalog/`, `workbook/`, `rules/`: looks, scroll facts, gear knowledge, rules.

## Built with

JSON files written by the hub and import scripts.

## Related repos

| Repo | Relation |
| --- | --- |
| [or1ns-web-apps](https://github.com/or1n/or1ns-web-apps) | umbrella: links every repo as a submodule |
| [or1ns-web-apps-msclassic-hub](https://github.com/or1n/or1ns-web-apps-msclassic-hub) | uses this repo |
| [or1ns-web-apps-msclassic-nx-portfolio](https://github.com/or1n/or1ns-web-apps-msclassic-nx-portfolio) | uses this repo |

Not in this repo: databases, saved profiles and holdings, and raw page captures (the HTML, JS and CSS of other sites).

## Data and privacy

This repo holds methods (code, algorithms, parsers, tests) and game data. Personal data (saved profiles, holdings, databases, raw captures of other sites) stays on the PC and is never committed.

## Saving changes

From the umbrella repo: `node scripts/sync.mjs "what changed"` checks only the changed files, runs the tests, refuses private-looking files, commits and pushes.
