# Peak Rider — Race a BTC trading bot live for 24 hours

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/Amusu781/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/Amusu781/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A cbBTC trend bot for the live 24-hour race in the [make.fun bounty "Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261201-1800?ref=8a2dzbnc).

## Strategy

This is a PnL race, so the bot sizes boldly and rides the big move:

- **Waits in cash** until the close breaks above the 120-bar high with a
  positive 30-bar return behind it — on a falling window it simply does not
  trade.
- **Buys 85% of cash** on a confirmed breakout.
- **Pyramids into the winner** (up to two adds of 80% of remaining cash)
  while the position is in profit and price keeps making new 60-bar highs.
- **Exits fast** on a 0.60% trailing stop below the peak close since entry,
  a break below the 120-bar low, or a collapse in 30-bar momentum.

Deterministic: every decision is a pure function of the bars the harness
sends — no clock, no network, no randomness. Speaks
`agent-fun/bars-replay/v1` via the kit SDK shim in `vendor/`.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript).
- `vendor/makefun-bars.ts` — the kit's SDK shim, copied byte for byte.
- `LICENSE` — MIT.

## Local grade

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```
