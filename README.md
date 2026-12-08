# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/akuntestinger/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/akuntestinger/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for the make.fun bounty **token-radar-01**: it reads a sealed DefiLlama snapshot of every protocol, ranks the ones that record no token by what their launch would be worth, and writes a web dashboard with the board, a detail view per protocol, and the steps to farm it.

## How it works

- `main.ts` (Node 22, standard library only) reads the snapshot, scores every pre-token protocol with the model in `lib/model.ts`, and writes `board.json`, `data.js`, `dashboard/` and `screenshots/` plus `dossier.json` (via `vendor/makefun-board.ts`).
- The value model (`radar-2`) prices a protocol at its TVL times its category's own market rate — the median market-cap-to-TVL of the live-token protocols in that category, taken from the snapshot itself — adjusted for seven-day growth and for how long it has run with no token. No protocol name is special-cased.
- The dashboard is a static page with no network: search, category and chain filters, a watchlist-only toggle, sorting, a top-5 spotlight, a live-token view, and a detail view for every protocol with the model's breakdown, live comparables and a farm plan.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=7jnbeqfe&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
