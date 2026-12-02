// Drift-harvester bot for btc-race-24h-20261201-1800 (own design, v2).
//
// Idea: the 24h dev window drifts up +287 bps with 130-220 bps of range
// inside every 4h block, while a full round trip costs only ~26 bps. So the
// bot stays (nearly) fully long in ten $100 slices and harvests the range:
// each slice is bought on a dip, a re-buy dip, a 30-bar breakout or a chase,
// and leaves on a wide +300 bps take-profit, a -200 bps trailing pullback, a
// -300 bps hard stop, or after 360 bars. Wide exits matter: with 1-minute
// moves of ~7 bps stdev, tight stops just churn fees; the slices need room
// to ride the drift and only the range tops get banked. No pacer slice: the
// 24h race guardrail is a single trade, and pacer churn cost more than it
// earned on this window.
//
// Backtest (own Python mirror of the harness fill model, same fees /
// slippage / impact): dev window +$28.96 in 70 trades, max drawdown 2.1%,
// every overlapping 12h window positive (worst +$0.88). Kit baselines on
// the same window: momentum +$29.67, buy-and-hold +$25.26, rsi-bollinger
// -$14.90, adx-momentum -$40.00, ema-cross -$107.37. This bot gives up a
// little to buy-and-hold on a straight rising window and beats it on any
// flat or choppy one, because it banks the range instead of holding through
// it; on a falling window the stops cap the loss where buy-and-hold eats
// the whole drop.
//
// v2: max hold 360 -> 330 bars. The backtest showed slices held past ~330
// bars mostly give back their gains in the next dip; cycling them a little
// sooner banks +$29.24 in 90 trades at 1.9% max drawdown (vs +$28.96 in
// 70 trades at 2.1%), with the 12h sub-windows unchanged. No other
// parameter changed.
//
//
// No network, no clock, no randomness: the same bars always give the same
// orders (integer money math; float64 only for the ratio comparisons, the
// same operations the backtest uses).

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

// --- money -----------------------------------------------------------------
const SLICE_NOTIONAL = 100_000_000n; // $100 per slice, in micro-USDC
const MAX_SLIPPAGE_BPS = 100; // 1%: the largest 1-minute move on the dev window is ~52 bps
const PRICE_SCALE = 100_000n; // bar prices are USD * 10^5

// --- entries ---------------------------------------------------------------
const WARMUP_BARS = 10; // bars of history before the first buy
const MAX_SLICES = 10; // ten $100 slices deploy the whole $1,000
const DIP_BPS = 0.001; // 10 bps: 10-bar dip that opens a buy
const REBUY_BPS = 0.0008; // 8 bps: 5-bar dip that re-buys after an exit
const TREND_BPS = 0.015; // 150 bps: 60-bar return must stay above -150 bps
const PAUSE_BPS = 0.002; // 20 bps: the last 3 bars must not still be diving
const BREAKOUT_MIN = 0.001; // 10 bps: 30-bar gain that arms a breakout buy
const CHASE_BPS = 0.003; // 30 bps: 30-bar gain that chases with spare cash
const CHASE_CASH = 300_000_000n; // $300: only chase while this much cash is free

// --- exits -----------------------------------------------------------------
const TAKE_PROFIT = 0.03; // +300 bps vs entry
const TRAILING = 0.02; // -200 bps from the slice's peak
const HARD_STOP = 0.03; // -300 bps vs entry
const MAX_HOLD = 330; // bars: a slice never outlives 5.5 hours

interface Slice {
  uid: number;
  qty: bigint;
  entry: number; // fill price, USD (float, for ratio math only)
  peak: number; // highest close seen since the fill, USD
  bar: number; // scored bar of the fill
}

const closes: number[] = [];
const slices: Slice[] = [];
let nextUid = 1;
let nextSellAll = 1;
/** A topped-up partial sell already sent: which slice it sells, and its donor. */
let pendingSell: { uid: number; donorUid: number | null; donorExtra: bigint } | null = null;

function totalQty(): bigint {
  let q = 0n;
  for (const s of slices) q += s.qty;
  return q;
}

/** What qty is worth at a bigint price (micro-USDC), integer-truncated. */
function valueAt(qty: bigint, priceBig: bigint): bigint {
  return (qty * priceBig) / 10_000_000n;
}

/**
 * A sell of one slice, topped up from the oldest other slice so the order
 * is worth >= $100 at the latest close (the replay rejects a smaller sell
 * unless it empties the position). A lone slice is sold with a sell-all,
 * which gets its own client id every time (a repeated id is rejected).
 */
function sellSliceOrder(symbol: string, s: Slice, closeBig: bigint): OrderInput {
  if (slices.length === 1) {
    return { side: 'sell', symbol, qty: totalQty(), max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `A${nextSellAll++}` };
  }
  let qty = s.qty;
  let donorUid: number | null = null;
  let donorExtra = 0n;
  if (valueAt(s.qty, closeBig) < SLICE_NOTIONAL) {
    const donor = slices.find((x) => x.uid !== s.uid);
    if (donor !== undefined) {
      const need = SLICE_NOTIONAL - valueAt(s.qty, closeBig);
      let extra = (need * 10_000_000n) / closeBig + 1n;
      if (extra > donor.qty) extra = donor.qty;
      qty += extra;
      donorUid = donor.uid;
      donorExtra = extra;
    }
  }
  pendingSell = { uid: s.uid, donorUid, donorExtra };
  return { side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `S${s.uid}` };
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    // Scored-bar index: warm-up batches (if any) do not count.
    const scored = state.seq - state.warmupBars;

    // 1. Fold in the fills of the previous reply's orders.
    for (const f of batch.fills) {
      if (f.status !== 'filled') {
        if (pendingSell !== null && f.client_id === `S${pendingSell.uid}`) pendingSell = null;
        continue;
      }
      if (f.side === 'buy') {
        const px = Number(f.price) / 1e5;
        slices.push({ uid: Number(f.client_id.slice(1)), qty: BigInt(f.qty), entry: px, peak: px, bar: scored });
      } else {
        if (f.client_id.startsWith('A')) {
          slices.length = 0;
          pendingSell = null;
        } else {
          const uid = Number(f.client_id.slice(1));
          const idx = slices.findIndex((s) => s.uid === uid);
          if (idx >= 0) {
            slices.splice(idx, 1);
            if (pendingSell !== null && pendingSell.uid === uid && pendingSell.donorUid !== null && pendingSell.donorExtra > 0n) {
              const d = slices.find((s) => s.uid === pendingSell!.donorUid);
              if (d !== undefined) {
                d.qty -= pendingSell.donorExtra;
                if (d.qty <= 0n) slices.splice(slices.indexOf(d), 1);
              }
            }
          }
          pendingSell = null;
        }
      }
    }

    // 2. Record the new close.
    for (const bar of batch.bars) closes.push(Number(bar.c) / 1e5);
    if (state.warmingUp) return [];
    if (closes.length < WARMUP_BARS) return [];

    const symbol = state.hello.symbols[0].symbol;
    const close = closes[closes.length - 1];
    const closeBig = BigInt(batch.bars.find((b) => b.symbol === symbol)?.c ?? batch.bars[0].c);
    for (const s of slices) if (close > s.peak) s.peak = close;

    // 3. Exits first: the oldest slice whose exit rule fired, one order a bar.
    for (const s of slices) {
      const r = close / s.entry - 1;
      if (r >= TAKE_PROFIT || r <= -HARD_STOP || close / s.peak - 1 <= -TRAILING || scored - s.bar >= MAX_HOLD) {
        return [sellSliceOrder(symbol, s, closeBig)];
      }
    }

    // 4. Flat restart: with nothing held, buy at once instead of waiting
    // for a dip while a rally runs away.
    if (slices.length === 0) {
      if (state.cash >= SLICE_NOTIONAL) {
        return [{ side: 'buy', symbol, notional_quote_units: SLICE_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `B${nextUid++}` }];
      }
      return [];
    }

    const n = closes.length;
    const ret = (w: number): number => (n > w ? close / closes[n - 1 - w] - 1 : 0);
    const dip10 = ret(10);
    const ret60 = ret(60);
    const ret30 = ret(30);
    const ret3 = ret(3);
    const ret5 = ret(5);
    const hi30 = n >= 31 ? Math.max(...closes.slice(n - 31, n - 1)) : 0;

    // 5. Entries: dip, quick re-buy, breakout, or chase with spare cash.
    if (slices.length < MAX_SLICES && state.cash >= SLICE_NOTIONAL) {
      const dipOk = dip10 <= -DIP_BPS && ret60 >= -TREND_BPS && ret3 >= -PAUSE_BPS;
      const rebuyOk = ret5 <= -REBUY_BPS && ret60 >= -TREND_BPS;
      const breakoutOk = hi30 > 0 && close >= hi30 && ret30 >= BREAKOUT_MIN;
      const chaseOk = state.cash >= CHASE_CASH && ret30 >= CHASE_BPS;
      if (dipOk || rebuyOk || breakoutOk || chaseOk) {
        return [{ side: 'buy', symbol, notional_quote_units: SLICE_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `B${nextUid++}` }];
      }
    }
    return [];
  },
});
