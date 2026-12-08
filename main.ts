// BTC Ledger bot: disciplined trend follower with drawdown control.
//
// Strategy (see STRATEGY.md for the full reasoning):
//   - Per asset (ETH, SOL, RAY, quoted in BTC) keep the closes; enter only when
//     the fast EMA (12) is above the slow EMA (21) AND the 6-candle momentum
//     (close / close 6 steps ago - 1) exceeds +1.2%. Buy 50% of total holdings.
//   - Exit when the fast EMA crosses back below the slow EMA (sell 100%),
//     or when total holdings fall 3% from the peak at the start of the current
//     invested stretch (drawdown brake: liquidate everything, pause 12 steps).
//   - Take-profit: when a position is up 10% from its entry close, sell 50%
//     of total holdings once for that position (with the standard 50% position
//     size this banks nearly the whole gain), so a strong run is locked in
//     instead of being ridden back down into the close.
//   - At most 2 entries per asset; a second entry only on momentum above 2.4%.
//   - 2-step cooldown after a sell; no new entries in the last 3 steps
//     (an order decided on the last step never fills).
//   - Deterministic: no randomness, no clock, no network, no model calls.
//     Prices are exact integers (BigInt); EMAs use IEEE doubles, the same
//     arithmetic in both runs, so the two grading runs agree line for line.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit.
//     One line per asset per 15-minute step, in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20..100, percent of total holdings). Anything else counts as a hold.
//   - Read lines until end of input, then exit.
//
// What the bot tracks, only as far as its decisions need:
//   - An order decided on an asset's line fills at the open of that asset's next
//     candle (t + 15 minutes). So when the asset's next line closes at exactly
//     t + 15 minutes the order filled: a buy leaves it holding, a sell of 100%
//     leaves it holding none. When the next line is later (no candle at the next
//     step) the order was rejected and nothing changed. An order on the last
//     step never fills.
//   - It tracks its own BTC balance and positions from the fills it has seen,
//     so it never issues a buy it believes the replay would reject for
//     insufficient BTC, and its total-holdings estimate is the replay's E.

const STEP_MS = 15 * 60_000;
const FAST = 12;
const SLOW = 21;
const MOM_K = 6;
const MOM_THR = 0.012;
const BUY_PCT = 50;
const MAX_ENTRIES = 2;
const BRAKE = 0.03;
const BRAKE_PAUSE = 12;
const LOCK_THR = 0.10; // take-profit: a position up 10% from its entry close banks 50% of total holdings, once per position
const COOLDOWN = 2;
const LAST_ENTRY_STEP = 285; // the window is 288 steps; orders on the last steps never fill
const HOLD = { action: 'hold' } as const;

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;
type Asset = (typeof ASSETS)[number];

interface Pending {
  side: 'buy' | 'sell';
  amount: bigint; // buy: spend in pBTC; sell: quantity in 1e-12 units
  t: number;
}

const balance = { value: 1_000_000_000_000n }; // pBTC
const pos = new Map<Asset, bigint>();
const pending = new Map<Asset, Pending>();
const closes = new Map<Asset, bigint[]>();
const peakClose = new Map<Asset, number>();
const entryClose = new Map<Asset, number>(); // close at the step a position's first buy filled
const locked = new Map<Asset, boolean>(); // take-profit already taken for the current position
const entries = new Map<Asset, number>();
const coolUntil = new Map<Asset, number>();
let tradePeak = 1_000_000_000_000n; // equity peak at the start of the current invested stretch
let brakeUntil = -1;
let step = -1;
let lastT = 0;

for (const a of ASSETS) {
  pos.set(a, 0n);
  closes.set(a, []);
  peakClose.set(a, 0);
  entryClose.set(a, 0);
  locked.set(a, false);
  entries.set(a, 0);
  coolUntil.set(a, -1);
}

function valueOf(qty: bigint, price: bigint): bigint {
  return (qty * price) / 1_000_000_000_000n;
}

function totalHoldings(): bigint {
  let e = balance.value;
  for (const a of ASSETS) {
    const q = pos.get(a)!;
    const cs = closes.get(a)!;
    if (q > 0n && cs.length > 0) e += valueOf(q, cs[cs.length - 1]);
  }
  return e;
}

function ema(prices: number[], period: number): number {
  const k = 2 / (period + 1);
  let e = prices[0];
  for (let i = 1; i < prices.length; i++) e = prices[i] * k + e * (1 - k);
  return e;
}

function buy(asset: Asset, t: number, pct: number): object {
  const e = totalHoldings();
  const spend = (e * BigInt(pct)) / 100n;
  let pendingSpend = 0n;
  for (const p of pending.values()) if (p.side === 'buy') pendingSpend += p.amount;
  if (spend > balance.value - pendingSpend) return HOLD;
  pending.set(asset, { side: 'buy', amount: spend, t });
  return { action: 'buy', pct };
}

function sell(asset: Asset, t: number, pct: number): object {
  const cs = closes.get(asset)!;
  if (cs.length === 0) return HOLD;
  const e = totalHoldings();
  let amt = ((e * BigInt(pct)) / 100n) * 1_000_000_000_000n / cs[cs.length - 1];
  if (amt <= 0n || pos.get(asset)! === 0n) return HOLD;
  if (amt >= pos.get(asset)!) amt = pos.get(asset)!;
  pending.set(asset, { side: 'sell', amount: amt, t });
  return { action: 'sell', pct };
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' || !ASSETS.includes(asset as Asset) ||
    !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)
  ) return HOLD;
  const a = asset as Asset;
  const tt = t as number;
  const o = BigInt(open as string);
  const k = BigInt(close as string);

  if (tt !== lastT) {
    step += 1;
    lastT = tt;
  }

  // Fill detection for this asset's pending order: it filled at this candle's
  // open only when this is the very next step.
  const p = pending.get(a);
  if (p !== undefined) {
    pending.delete(a);
    if (tt === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const qty = ((p.amount * 9970n) / 10000n) * 1_000_000_000_000n / o;
        if (qty > 0n) {
          balance.value -= p.amount;
          pos.set(a, pos.get(a)! + qty);
          entries.set(a, entries.get(a)! + 1);
          peakClose.set(a, Number(k));
          entryClose.set(a, Number(k));
          locked.set(a, false);
        }
      } else {
        const proceeds = (valueOf(p.amount, o) * 9970n) / 10000n;
        balance.value += proceeds;
        const rest = pos.get(a)! - p.amount;
        pos.set(a, rest <= 0n ? 0n : rest);
        if (pos.get(a) === 0n) entries.set(a, 0);
      }
    }
    // else: rejected (no candle at the next step), nothing changed.
  }

  closes.get(a)!.push(k);
  if (pos.get(a)! > 0n) peakClose.set(a, Math.max(peakClose.get(a)!, Number(k)));

  // Drawdown brake, measured from the peak at the start of the current
  // invested stretch. The peak re-bases when flat, so a liquidation never
  // locks the bot out of the rest of the window.
  const eq = totalHoldings();
  const anyHeld = ASSETS.some((x) => pos.get(x)! > 0n);
  if (!anyHeld && pending.size === 0) tradePeak = eq;
  if (eq > tradePeak) tradePeak = eq;
  if (BRAKE > 0 && anyHeld && eq * 100n < tradePeak * BigInt(Math.round((1 - BRAKE) * 100))) {
    brakeUntil = step + BRAKE_PAUSE;
    if (pos.get(a)! > 0n) return sell(a, tt, 100);
  }
  if (step <= brakeUntil) return HOLD;
  if (step >= LAST_ENTRY_STEP) return HOLD;

  const cs = closes.get(a)!;
  if (cs.length < SLOW + 2) return HOLD;
  const nums = cs.map((x) => Number(x));
  const emaF = ema(nums, FAST);
  const emaS = ema(nums, SLOW);
  const mom = nums.length > MOM_K ? nums[nums.length - 1] / nums[nums.length - 1 - MOM_K] - 1 : 0;
  const holding = pos.get(a)! > 0n;

  if (holding) {
    if (emaF < emaS) {
      coolUntil.set(a, step + COOLDOWN);
      return sell(a, tt, 100);
    }
    // Take-profit: once a position is up 10% from its entry close, bank 50%
    // of total holdings. With the standard 50% position size that is nearly
    // the whole position, so a strong run is locked in instead of being ridden
    // back down into the close; the small remainder still rides the EMA exit.
    if (LOCK_THR > 0 && !locked.get(a) && entryClose.get(a)! > 0 && Number(k) / entryClose.get(a)! - 1 > LOCK_THR) {
      locked.set(a, true);
      return sell(a, tt, 50);
    }
    if (entries.get(a)! < MAX_ENTRIES && mom > 2 * MOM_THR && emaF > emaS) {
      return buy(a, tt, BUY_PCT);
    }
    return HOLD;
  }
  if (step < coolUntil.get(a)!) return HOLD;
  if (emaF > emaS && mom > MOM_THR) return buy(a, tt, BUY_PCT);
  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
