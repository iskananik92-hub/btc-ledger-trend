# Strategy: BTC Ledger trend follower

## The market

The bot trades ETH, SOL and RAY against BTC, on 15-minute candles quoted in
BTC, over a 288-step (3-day) window. It starts with 1.0 BTC of paper money.
Every trade pays 0.3% and fills at the open of the asset's next candle, so a
signal only pays if the move it rides is bigger than the fee plus the
open/close gap. The score is the final BTC times one minus the worst
drawdown, so a drawdown costs exactly as much as the same-sized loss in final
BTC — protecting the downside is worth as much as chasing the upside.

## What the practice window taught us

On the practice window (1–4 December, BTC down ~11% in USD, alts up 7–10%
in BTC terms) the naive momentum baseline that trades every candle flip
scores 0.62: 440 trades, 0.23 BTC of fees, 21% drawdown. Fees and whipsaws
are the enemy, not the trend. A bot that only trades on a confirmed trend
scores 1.058 with 6 trades. Buy-and-hold scores 1.067 on that window, but it
is regime-blind: in a downtrend it would give back ~8%, while a trend
follower simply stays in cash (score 1.0). With only 3 paid places, the
entry must survive either regime, so we take the trend follower's small
uptrend penalty in exchange for its downtrend protection.

## The rules

Per asset, on each candle close:

1. **Trend filter.** Fast EMA (12 candles) above slow EMA (21 candles).
2. **Momentum confirmation.** Close at least 1.2% above the close 6 candles
   (90 minutes) ago. This is about 1.4× the typical 6-candle noise, so
   sideways chop does not trigger it.
3. **Entry.** Buy 50% of total holdings. At most two entries per asset; a
   second entry only when momentum exceeds 2.4%. With 50% sizing the bot can
   hold at most two assets at once, and it never issues a buy its own ledger
   says the replay would reject for insufficient BTC.
4. **Exit.** Sell 100% when the fast EMA crosses back below the slow EMA.
   No trailing stop: in testing, 1.0–2.0% trailing stops cut the practice
   score (0.99–1.01 vs 1.058) because normal 15-minute noise trips them and
   the bot re-enters at a worse price. Momentum-based exits were worse still
   (exit when 6-candle momentum turns negative: 0.959, 25 trades; below
   −0.5%: 1.020, 18 trades) — momentum is too noisy to exit on.
5. **Take-profit.** When a position is up 10% from its entry close, sell
   50% of total holdings once for that position. With the standard 50%
   position size that banks nearly the whole gain, so a strong run is locked
   in instead of being ridden back down into the close; the small remainder
   still rides the EMA exit. Tested thresholds: 8% scores 1.060 with a lower
   final BTC (1.0735), 10% scores 1.070, 12% never triggers on practice
   (identical to no take-profit). Selling a true 50% of the position instead
   scored slightly worse (1.068), as did selling 100% at +10% (1.062).
6. **Drawdown brake.** If total holdings fall 3% below the peak at the start
   of the current invested stretch, liquidate everything and pause new
   entries for 12 steps. The peak re-bases when the bot is flat, so a
   liquidation never locks it out of the rest of the window.
7. **Cooldown and endgame.** Two steps of cooldown after a sell, and no new
   entries from step 285 on (the window is 288 steps; an order decided on
   the last steps never fills).

## Bookkeeping

The bot tracks its own BTC balance and positions from the fills it has
seen: an order decided on an asset's line fills at the next candle's open
only when that candle closes exactly 15 minutes later. It values positions
at the latest close, exactly as the replay's total holdings E. All money
math is exact integer arithmetic (pBTC, BigInt); EMAs use IEEE doubles, the
same in both grading runs, so the two runs agree line for line. No
randomness, no clock, no network, no model calls.

## Practice results (kit grade-local, process driver)

| entry | score | final BTC | worst drawdown | trades |
| --- | --- | --- | --- | --- |
| hold (never trades) | 1.0000 | 1.0000 | 0.00% | 0 |
| momentum baseline | 0.6209 | 0.7880 | 21.20% | 440 |
| this bot (before take-profit) | 1.0579 | 1.0806 | 2.09% | 6 |
| **this bot (with +10% take-profit)** | **1.0700** | **1.0836** | **1.25%** | **7** |

Split-half: first half 0.9864 (flat market, mostly cash), second half 1.0576
(the uptrend) without the take-profit, 1.0733 with it. Stress paths built
from the practice closes for the revision check: a steady −8% downtrend
scores 0.9924 with and without the take-profit (the lock never fires there);
a 6% V-dip scores 1.0513 without it and 1.0470 with it — a 0.004 gap on a
synthetic path where banking the gain forgoes part of the recovery. (The
first build's own stress runs: smooth-crash 1.0288 with 0.30% drawdown,
steady downtrend 1.0000 with no trades.)
