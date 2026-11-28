# makefun-token-radar-entry

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hulai88488/makefun-token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hulai88488/makefun-token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: 226 pre-token protocols ranked by implied value, each with a concrete farm plan, on a dark dashboard with a model sandbox that re-ranks the board live.

## The model (radar-2)

Implied value follows only from the snapshot's own figures — TVL, seven-day growth, and how long a protocol has run with no token. The token multiple falls gently as TVL grows, because the largest pools hold the most mercenary capital:

```
multiple(tvl) = clamp(0.30 x (tvl / 100M)^-0.08, 0.10, 0.30)
implied = round(tvl x multiple(tvl) x (1 + clamp(change_7d, -60, 120) / 100 x 0.6)
                x (0.55 + min(age_days, 1460) / 1460 x 0.45))
```

The board covers all 40 watchlist protocols and adds every rankable pre-token protocol below the $50M floor (186 more). Live-token protocols are set aside with their market caps shown. Farm plans are derived from each protocol's category, chains, TVL and age — never from a hand-written list of names.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=b4dch6vj&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
