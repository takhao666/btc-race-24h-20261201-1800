# btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/takhao666/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/takhao666/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A drift-harvester BTC trading bot. It trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute, in make.fun's "Race a BTC trading bot live for 24 hours" bounty: ten $100 slices stay (nearly) fully long and harvest the range — each slice is bought on a 10-bar dip, a 5-bar re-buy dip, a 30-bar breakout, or a chase, and leaves on a +300 bps take-profit, a −200 bps trailing pullback, a −300 bps hard stop, or after 330 bars. Deterministic: no network, no wall clock, no randomness — the same bars always give the same orders. On the dev window it makes +$28.95 in 70 trades (v1, max drawdown 2.0%) as graded by the kit's own local grader; v2 cycles slices a little sooner (330-bar max hold) for +$29.24 in 90 trades at 1.9% max drawdown in the backtest mirror.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=hvn9m3q0&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
