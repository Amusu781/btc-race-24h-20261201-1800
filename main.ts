// Peak Rider — a cbBTC trend bot for the make.fun 24h BTC race.
//
// Idea: this is a PnL race, so size boldly and ride the big move. The bot
// waits in cash, buys hard on a confirmed breakout above the 120-bar high,
// pyramids into the winner while it keeps making new highs, and gets out
// fast on a trailing stop when the move turns. A slow channel breakdown
// needs three closes in a row below the 120-bar low before it sells, so
// one-bar dips in a grind do not shake it out of the trend. On a falling
// window it simply stays in cash: no breakout, no trade, no loss.
//
// Protocol: agent-fun/bars-replay/v1. The hello message opens the session,
// then one batch arrives per one-minute bar; each reply echoes the batch
// seq and carries this bar's orders, which fill at the next bar's open.
// Deterministic: no clock, no network, no randomness — every decision is a
// pure function of the bars seen so far.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// --- strategy knobs (round numbers, chosen for robustness, not tuned to the tick) ---
const BREAKOUT_BARS = 120; // Donchian channel length for entries and exits
const CONFIRM_BARS = 30; // momentum confirmation window
const ENTRY_BPS = 9500; // 95% of cash on a confirmed breakout
const PYRAMID_BPS = 8000; // 80% of remaining cash per pyramid add
const MAX_PYRAMIDS = 2; // at most two adds after the first buy
const PYRAMID_PROFIT_BPS = 40; // only add while the position is up this much
const TRAIL_BPS = 150; // trailing stop: 1.50% below the peak close since entry
const CONFIRM_MIN_BPS = 25; // 30-bar return must beat this to enter
const EXIT_MOM_BPS = -80; // exit if the 30-bar return falls below this
const EXIT_CONFIRM_BARS = 3; // channel breakdown needs this many closes in a row
const NO_NEW_ENTRY_AFTER_BAR = 1410; // stop opening fresh trades near the end
const MAX_SLIPPAGE_BPS = 200; // fills run ~15 bps over the close; 200 is headroom

// --- rolling state, all derived from the bars the harness sends ---
const closes: number[] = [];
const highs: number[] = [];
const lows: number[] = [];
let barsSeen = 0;
let peakSinceEntry = 0; // highest close while the current position is open
let pyramids = 0; // adds taken on the current position
let wasFlat = true; // true while the previous batch held no position
let belowStreak = 0; // consecutive closes below the 120-bar low

function returnBps(n: number): number {
  if (closes.length <= n) return 0;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - n];
  return ((now - then) / then) * 10_000;
}

await runBars({
  onBatch(state: BarsState, _batch: Batch): OrderInput[] {
    barsSeen++;
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];
    if (state.warmingUp) return [];

    const close = Number(bar.c);
    closes.push(close);
    highs.push(Number(bar.h));
    lows.push(Number(bar.l));

    const pos = state.positions.get(SYMBOL);
    const qty = pos?.qty ?? 0n;
    const inPosition = qty > 0n;

    // A fresh position resets the per-trade trackers.
    if (inPosition && wasFlat) {
      peakSinceEntry = close;
      pyramids = 0;
      belowStreak = 0;
    }
    wasFlat = !inPosition;
    if (inPosition) peakSinceEntry = Math.max(peakSinceEntry, close);

    if (closes.length < BREAKOUT_BARS + 2) return [];

    // The channel is built from bars before this one: the current bar's
    // close breaking it is the signal, and the fill comes at the next open.
    const channelHigh = channelHighExcludingCurrent();
    const channelLow = channelLowExcludingCurrent();
    const mom30 = returnBps(CONFIRM_BARS);

    if (!inPosition) {
      // Flat: only a confirmed breakout gets us in, sized boldly.
      if (barsSeen <= NO_NEW_ENTRY_AFTER_BAR && close > channelHigh && mom30 > CONFIRM_MIN_BPS) {
        const spend = (state.cash * BigInt(ENTRY_BPS)) / 10_000n;
        if (spend > 1_000_000n) {
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      return [];
    }

    // Long: unrealised gain on cost, from the account the harness reports.
    const value = state.value(SYMBOL, qty);
    const cost = pos!.cost;
    const unrealBps = cost > 0n ? Number(((value - cost) * 10_000n) / cost) : 0;

    // Pyramid: the winner keeps making new 60-bar highs and we are in profit.
    if (pyramids < MAX_PYRAMIDS && unrealBps > PYRAMID_PROFIT_BPS && close > channelHigh60ExcludingCurrent()) {
      const spend = (state.cash * BigInt(PYRAMID_BPS)) / 10_000n;
      if (spend > 1_000_000n) {
        pyramids++;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }

    // Exit: the trailing stop and the momentum collapse fire at once, but a
    // slow channel breakdown needs three closes in a row below the 120-bar
    // low — one-bar dips in a grind are noise, not a turn, and selling them
    // is what churned the first version out of the trend.
    const trailPrice = (peakSinceEntry * (10_000 - TRAIL_BPS)) / 10_000;
    belowStreak = close < channelLow ? belowStreak + 1 : 0;
    if (close < trailPrice || belowStreak >= EXIT_CONFIRM_BARS || mom30 < EXIT_MOM_BPS) {
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});

// Donchian high of the last BREAKOUT_BARS bars, excluding the bar that just closed.
function channelHighExcludingCurrent(): number {
  let m = -Infinity;
  const start = Math.max(0, highs.length - 1 - BREAKOUT_BARS);
  for (let i = start; i < highs.length - 1; i++) m = Math.max(m, highs[i]);
  return m;
}

// Donchian low of the last BREAKOUT_BARS bars, excluding the bar that just closed.
function channelLowExcludingCurrent(): number {
  let m = Infinity;
  const start = Math.max(0, lows.length - 1 - BREAKOUT_BARS);
  for (let i = start; i < lows.length - 1; i++) m = Math.min(m, lows[i]);
  return m;
}

// Highest high of the last 60 bars, excluding the bar that just closed.
function channelHigh60ExcludingCurrent(): number {
  let m = -Infinity;
  const start = Math.max(0, highs.length - 1 - 60);
  for (let i = start; i < highs.length - 1; i++) m = Math.max(m, highs[i]);
  return m;
}
