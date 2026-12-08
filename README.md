# btc-ledger-trend

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/iskananik92-hub/btc-ledger-trend/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/iskananik92-hub/btc-ledger-trend/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A disciplined trend-following bot for make.fun's BTC Ledger bounty. It trades ETH, SOL and RAY against BTC on 15-minute candles: it enters only on a confirmed trend (fast EMA 12 above slow EMA 21, plus 6-candle momentum above 1.2%), buys 50% of total holdings, exits on an EMA cross-down, and liquidates everything if holdings fall 3% from the peak of the current invested stretch. See STRATEGY.md for the full reasoning and practice results.

## Run it

```sh
node main.ts
```

The bot reads one JSON candle per line on stdin and writes exactly one decision per line on stdout (`{"action":"hold"}`, `{"action":"buy","pct":N}` or `{"action":"sell","pct":N}`), then exits at end of input. No network, no model calls, deterministic.

---

<sub>Entered on [make.fun](https://make.fun/?ref=silver-meteor-34-3295&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
