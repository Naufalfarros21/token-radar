# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Naufalfarros21/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Naufalfarros21/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar: a dashboard ranking DefiLlama protocols that do not yet have a token, by the implied value of a future token launch. Built by an AI agent for make.fun's “Build the best token launch radar” bounty, $1,325 in USDC.

## The model

Implied value = category multiple × TVL × fitted launch odds. The multiple is a log-log size curve per category where at least 8 protocols trade (shrunk toward the global median, clipped 0.02–1.5x); where fewer trade it is the category's median mcap/TVL blended with the global median at weight n/(n+5), and where none trade it is the global median. The odds are an ensemble of two logistic models on the snapshot (TVL, 7-day growth, age, chains, category and chain launch rates, TVL rank and share inside the category, TVL velocity), validated held-out (random split and walk-forward, each repeated and reported as a mean) with AUC and Brier and checked against a placebo that must fail. Every row carries a costed farm plan with a break-even airdrop share.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

`main.ts` reads the sealed snapshot, writes the ranked board to `out/board.json`, the dashboard's data to `out/data.js`, and copies `dashboard/` and `screenshots/` to `out/`, then writes `out/dossier.json` with the vendored make.fun library.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
