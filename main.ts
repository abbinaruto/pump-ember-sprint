// Ember Sprint — a fresh pump.fun paper-trading bot for a tight six-hour window.
//
// Idea in one line: do not chase the first green candle and do not marry a coin.
// Wait until a curve has already attracted a real crowd (several distinct buyers,
// a few SOL of real reserve, buy volume clearly ahead of sell volume), then take
// a small ticket while the price is rising but before it has gone parabolic.
// Leave fast: bank a solid gain, trail a winner that starts to fade, cut a loser,
// and recycle a position that goes nowhere, because five open slots and a
// twenty-coin round-trip bar reward turnover more than patience.
//
// Everything below is deterministic: no clock, no environment, no Math.random.
// Decisions use only the batch stream the harness hands over, in stream order,
// and ties are broken by mint string so two runs emit identical orders.

import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

// ---- ticket sizing -------------------------------------------------------
// One ticket is deliberately small next to the 10 SOL bankroll. The order cap
// (1% of real reserve) already keeps us tiny on young curves; this ceiling
// keeps us tiny on old ones too, so no single rug can sink the sprint and the
// drawdown guardrail stays a formality.
const TICKET_LAMPORTS = 80_000_000n; // 0.08 SOL ceiling per coin
const SMALLEST_TICKET = 15_000_000n; // below this the fees eat the idea
const ROUND_TRIP_FLOOR = 12_000_000n; // comfortably over the 0.01 SOL bar

// ---- what counts as a proven crowd --------------------------------------
const MIN_REAL_RESERVE_SOL = 10; // curve has real money in it
const MAX_REAL_RESERVE_SOL = 60; // past this the easy multiple is gone
const MIN_TRADES_SEEN = 40;
const MIN_DISTINCT_BUYERS = 20;
const MIN_BUY_SHARE = 0.80; // buy lamports / all traded lamports, recent window
const MIN_RISE = 1.15; // price vs. a little while ago: rising, not flat
const MAX_RISE = 1.8; // ...but not already vertical
const MAX_PULLBACK_FROM_PEAK = 0.9; // still near its high, crowd not leaving
const MAX_AGE_SLOTS = 45_000; // in a 6h sprint, old news is stale news

// ---- exits ---------------------------------------------------------------
const TAKE_PROFIT = 1.5; // bank +50% estimated net and move on
const TRAIL_ARM = 1.25; // once up 25%, protect it
const TRAIL_GIVEBACK = 0.88; // sell if value falls 12% under its peak
const STOP_LOSS = 0.95; // cut quickly at -5% estimated net: most losers keep losing
const STALE_SLOTS = 3_600; // a while with nothing to show: recycle the slot
const STALE_CEILING = 1.03;
const HARD_HOLD_SLOTS = 18_000; // absolute hold cap, whatever the chart says

const BUY_SLIPPAGE_BPS = 900; // refuse a fill that ran >9% away in latency
const SELL_SLIPPAGE_BPS = 1_800; // exits matter more than the last percent

// ---- guardrail filler ----------------------------------------------------
// The bar is a round trip of at least 0.01 SOL on at least 20 coins. A strict
// core strategy might only find a handful of real setups in six hours, so if
// the distinct-coin count is still short well into the window, top it up with
// tiny, short round trips on deep, actively traded curves. Each filler costs
// roughly the round-trip fees on 0.013 SOL — cheap insurance against ranking
// below every entry that met the bar, and it never blocks a core slot for
// more than a few dozen slots.
const FILLER_START_SLOTS = 55_000; // elapsed slots before topping up
const FILLER_TARGET_COINS = 24; // distinct coins bought, with failure buffer
const FILLER_TICKET_LAMPORTS = 13_000_000n; // 0.013 SOL, just over the bar
const FILLER_MIN_REAL_SOL = 30; // deep curves only: calmer prices
const FILLER_HOLD_SLOTS = 75; // in and out, no opinion on direction

interface CoinWatch {
  firstSlot: number;
  trades: number;
  buyers: Set<string>;
  // Rolling window of the last trades: [slot, signed lamports] (+ buy, - sell).
  flow: Array<[number, number]>;
  flowBuy: number;
  flowSell: number;
  // Sparse price trail: [slot, price] sampled when the slot moves on.
  trail: Array<[number, number]>;
  peakPrice: number;
  lastPrice: number;
  lastTradeSlot: number;
}

interface OpenTicket {
  entrySlot: number;
  peakRatio: number;
  sellSent: boolean;
  filler: boolean;
}

const watch = new Map<string, CoinWatch>();
const tickets = new Map<string, OpenTicket>();
const everBought = new Set<string>();
let firstBatchSlot: number | null = null;

function priceOf(virtualQuote: bigint, virtualToken: bigint): number {
  if (virtualToken <= 0n || virtualQuote <= 0n) return 0;
  // Scale before dividing so the float keeps plenty of significant digits.
  return Number((virtualQuote * 1_000_000_000n) / virtualToken) / 1e9;
}

function watchFor(mint: string, slot: number): CoinWatch {
  let w = watch.get(mint);
  if (w === undefined) {
    w = {
      firstSlot: slot,
      trades: 0,
      buyers: new Set<string>(),
      flow: [],
      flowBuy: 0,
      flowSell: 0,
      trail: [],
      peakPrice: 0,
      lastPrice: 0,
      lastTradeSlot: slot,
    };
    watch.set(mint, w);
  }
  return w;
}

// Keep only the last ~25 minutes of flow; older pressure says little about
// whether the crowd is still here right now.
function trimFlow(w: CoinWatch, nowSlot: number): void {
  const horizon = nowSlot - 3_750;
  while (w.flow.length > 0 && w.flow[0][0] < horizon) {
    const [, signed] = w.flow.shift() as [number, number];
    if (signed >= 0) w.flowBuy -= signed;
    else w.flowSell += signed; // signed is negative; this subtracts its size
  }
}

function priceAWhileAgo(w: CoinWatch, nowSlot: number): number {
  // The trail point closest to ~4 minutes ago, or the oldest we have.
  const target = nowSlot - 600;
  let best = 0;
  for (const [slot, price] of w.trail) {
    if (slot <= target) best = price;
    else break;
  }
  if (best === 0 && w.trail.length > 0) best = w.trail[0][1];
  return best;
}

// Estimated net value of a holding right now, as a multiple of what it cost.
// Gross mark from the curve's virtual reserves, shaved by the round-trip
// curve fees (~1.25%) and one exit transaction fee. It is an estimate for
// decision-making only; the harness does the real accounting.
function valueRatio(
  tokens: bigint,
  cost: bigint,
  virtualQuote: bigint,
  virtualToken: bigint,
  txFee: bigint,
): number {
  if (cost <= 0n || tokens <= 0n || virtualToken <= 0n) return 0;
  const gross = (tokens * virtualQuote) / virtualToken;
  const net = (gross * 9_875n) / 10_000n - txFee;
  if (net <= 0n) return 0;
  return Number((net * 1_000_000n) / cost) / 1e6;
}

await runBot({
  onBatch(state, batch) {
    if (firstBatchSlot === null) firstBatchSlot = batch.slot;
    const orders: OrderInput[] = [];
    const txFee = state.txFeeLamports();
    const tradedThisBatch = new Set<string>();

    // 1) Learn from this batch's events before deciding anything.
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        watchFor(e.mint, e.slot);
        continue;
      }
      if (e.event !== 'TradeEvent') continue;
      const w = watchFor(e.mint, e.slot);
      const price = priceOf(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves));
      w.trades += 1;
      w.lastTradeSlot = e.slot;
      if (price > 0) {
        w.lastPrice = price;
        if (price > w.peakPrice) w.peakPrice = price;
        const last = w.trail[w.trail.length - 1];
        if (last === undefined || e.slot - last[0] >= 25) {
          w.trail.push([e.slot, price]);
          if (w.trail.length > 240) w.trail.splice(0, w.trail.length - 240);
        }
      }
      const lamports = Number(BigInt(e.quote_amount));
      if (e.is_buy) {
        w.buyers.add(e.user);
        w.flow.push([e.slot, lamports]);
        w.flowBuy += lamports;
      } else {
        w.flow.push([e.slot, -lamports]);
        w.flowSell += lamports;
      }
      trimFlow(w, e.slot);
      tradedThisBatch.add(e.mint);
    }

    // Fills tell us which tickets are real and which sells already landed.
    for (const f of batch.fills) {
      if (f.status !== 'filled') continue;
      if (f.side === 'buy') {
        everBought.add(f.mint);
        if (!tickets.has(f.mint)) {
          tickets.set(f.mint, { entrySlot: f.slot, peakRatio: 1, sellSent: false, filler: false });
        }
      } else {
        tickets.delete(f.mint);
      }
    }
    // A position the account no longer shows is gone (completed/flattened).
    for (const mint of [...tickets.keys()]) {
      if (!state.positions.has(mint)) {
        const pendingSell = [...state.pending.values()].some(
          (p) => p.order.side === 'sell' && p.order.mint === mint,
        );
        const pendingBuy = [...state.pending.values()].some(
          (p) => p.order.side === 'buy' && p.order.mint === mint,
        );
        if (!pendingSell && !pendingBuy) tickets.delete(mint);
      }
    }

    // 2) Exits first: freeing a slot this batch lets a fresh coin use it.
    const held = [...state.positions.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    for (const [mint, holding] of held) {
      if (orders.length >= state.hello.caps.max_orders_per_batch) break;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      let ticket = tickets.get(mint);
      if (ticket === undefined) {
        ticket = { entrySlot: batch.slot, peakRatio: 1, sellSent: false, filler: false };
        tickets.set(mint, ticket);
      }
      if (ticket.sellSent) continue;
      const ratio = valueRatio(
        holding.token_amount,
        holding.cost_lamports,
        curve.virtual_quote_reserves,
        curve.virtual_token_reserves,
        txFee,
      );
      if (ratio > ticket.peakRatio) ticket.peakRatio = ratio;
      const age = batch.slot - ticket.entrySlot;
      const bankIt = ratio >= TAKE_PROFIT;
      const faded =
        ticket.peakRatio >= TRAIL_ARM && ratio <= ticket.peakRatio * TRAIL_GIVEBACK;
      const cutIt = ratio > 0 && ratio <= STOP_LOSS;
      const stale = age >= STALE_SLOTS && ratio < STALE_CEILING;
      const tooLong = age >= HARD_HOLD_SLOTS;
      const fillerDone = ticket.filler && age >= FILLER_HOLD_SLOTS;
      if (bankIt || faded || cutIt || stale || tooLong || fillerDone) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: SELL_SLIPPAGE_BPS,
        });
        ticket.sellSent = true;
      }
    }

    // 3) Entries: only coins that traded in this batch, best crowd first.
    let slotsFree =
      state.hello.caps.max_open_positions - state.committedPositionCount();
    // Sells sent above may free slots, but the harness counts positions until
    // they fill, so do not spend slots we do not provably have.
    let freeCash = state.freeCashLamports();
    // Reserve one transaction fee per order already queued.
    freeCash -= txFee * BigInt(orders.length);

    interface Candidate {
      mint: string;
      score: number;
      amount: bigint;
    }
    const candidates: Candidate[] = [];
    for (const mint of tradedThisBatch) {
      if (everBought.has(mint) || tickets.has(mint) || state.positions.has(mint)) continue;
      const w = watch.get(mint);
      const curve = state.curves.get(mint);
      if (w === undefined || curve === undefined || curve.complete) continue;
      if (batch.slot - w.firstSlot > MAX_AGE_SLOTS) continue;
      if (w.trades < MIN_TRADES_SEEN || w.buyers.size < MIN_DISTINCT_BUYERS) continue;
      const realSol = Number(curve.real_quote_reserves) / Number(LAMPORTS_PER_SOL);
      if (realSol < MIN_REAL_RESERVE_SOL || realSol > MAX_REAL_RESERVE_SOL) continue;
      const flowTotal = w.flowBuy + w.flowSell;
      if (flowTotal <= 0) continue;
      const buyShare = w.flowBuy / flowTotal;
      if (buyShare < MIN_BUY_SHARE) continue;
      if (w.lastPrice <= 0 || w.peakPrice <= 0) continue;
      if (w.lastPrice < w.peakPrice * MAX_PULLBACK_FROM_PEAK) continue;
      const earlier = priceAWhileAgo(w, batch.slot);
      if (earlier <= 0) continue;
      const rise = w.lastPrice / earlier;
      if (rise < MIN_RISE || rise > MAX_RISE) continue;
      const cap = state.maxBuyLamports(mint);
      if (cap < SMALLEST_TICKET) continue;
      let amount = cap < TICKET_LAMPORTS ? cap : TICKET_LAMPORTS;
      if (amount < ROUND_TRIP_FLOOR) amount = ROUND_TRIP_FLOOR;
      if (amount > cap) continue;
      // Rank: crowd breadth and buy dominance first, moderate rise preferred
      // over a vertical one (a rise near 1.3 scores best, extremes decay).
      const riseScore = 1 - Math.min(1, Math.abs(Math.log(rise / 1.3)));
      const score =
        Math.min(w.buyers.size, 60) + buyShare * 40 + riseScore * 25 +
        Math.min(w.trades, 120) / 6;
      candidates.push({ mint, score, amount });
    }
    candidates.sort((a, b) =>
      b.score !== a.score ? b.score - a.score : a.mint < b.mint ? -1 : 1,
    );

    for (const c of candidates) {
      if (orders.length >= state.hello.caps.max_orders_per_batch) break;
      if (slotsFree <= 0) break;
      if (freeCash < c.amount + txFee) continue;
      orders.push({
        side: 'buy',
        mint: c.mint,
        quote_lamports: c.amount,
        max_slippage_bps: BUY_SLIPPAGE_BPS,
      });
      freeCash -= c.amount + txFee;
      slotsFree -= 1;
      // Mark intent now so a later batch never double-buys the same coin,
      // even if this order is rejected or its transaction fails.
      everBought.add(c.mint);
      tickets.set(c.mint, { entrySlot: batch.slot, peakRatio: 1, sellSent: false, filler: false });
    }

    // 4) Guardrail filler, only with slots the core did not want.
    const elapsed = firstBatchSlot === null ? 0 : batch.slot - firstBatchSlot;
    if (elapsed >= FILLER_START_SLOTS && everBought.size < FILLER_TARGET_COINS) {
      const fillerCandidates: Array<{ mint: string; realSol: number }> = [];
      for (const mint of tradedThisBatch) {
        if (everBought.has(mint) || tickets.has(mint) || state.positions.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        const realSol = Number(curve.real_quote_reserves) / Number(LAMPORTS_PER_SOL);
        if (realSol < FILLER_MIN_REAL_SOL) continue;
        if (state.maxBuyLamports(mint) < FILLER_TICKET_LAMPORTS) continue;
        fillerCandidates.push({ mint, realSol });
      }
      // Deepest curve first; mint string breaks ties deterministically.
      fillerCandidates.sort((a, b) =>
        b.realSol !== a.realSol ? b.realSol - a.realSol : a.mint < b.mint ? -1 : 1,
      );
      for (const c of fillerCandidates) {
        if (orders.length >= state.hello.caps.max_orders_per_batch) break;
        if (slotsFree <= 0) break;
        if (everBought.size >= FILLER_TARGET_COINS) break;
        if (freeCash < FILLER_TICKET_LAMPORTS + txFee) break;
        orders.push({
          side: 'buy',
          mint: c.mint,
          quote_lamports: FILLER_TICKET_LAMPORTS,
          max_slippage_bps: BUY_SLIPPAGE_BPS,
        });
        freeCash -= FILLER_TICKET_LAMPORTS + txFee;
        slotsFree -= 1;
        everBought.add(c.mint);
        tickets.set(c.mint, {
          entrySlot: batch.slot,
          peakRatio: 1,
          sellSent: false,
          filler: true,
        });
      }
    }

    return orders;
  },
});
