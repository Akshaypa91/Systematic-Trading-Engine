import test from 'node:test';
import assert from 'node:assert/strict';
import {
  completedDate,
  prepare,
  simulate,
  continuity,
  trendReturns,
  variants,
  feeModels,
} from '../src/utils/swingPortfolio.js';

const date = '2025-01-29';
const sessions = [date, '2025-01-30', '2025-01-31', '2025-02-03', '2025-02-04', '2025-02-05'];
const bar = { o: 100, c: 101, l: 99, h: 102, v: 500000 };
function fixture(n = 1) {
  const plans = Array.from({ length: n }, (_, i) => ({
    date,
    symbol: 'S' + i,
    factors: [i, 2, 1, 1, 3],
    entry: 100,
    stop: 97,
    target: 110,
    t2: 120,
    atr: 2,
    pivot: 100,
    trend: [0.1, 0.2, 0.3],
    ranges: [5, 6, 4, 5, 4, 5],
  }));
  const books = new Map(plans.map((p) => [p.symbol, new Map(sessions.map((d) => [d, { ...bar }]))]));
  return { plans, books, sessions, through: '2025-02-28' };
}

test('historical cut-off rolls at IST month boundary', () => {
  assert.equal(completedDate(Date.parse('2025-02-28T18:30Z')), '2025-02-28');
  assert.equal(completedDate(Date.parse('2025-02-28T18:29Z')), '2025-01-31');
});
test('all funding modes separate deposits from P&L', () => {
  for (const mode of ['reset', 'compound', 'add']) {
    const r = simulate(fixture(), 10000, mode);
    const [jan, feb] = r.months;
    assert.equal(jan.opening, 10000);
    assert.equal(feb.opening, mode === 'reset' ? 10000 : jan.end + (mode === 'add' ? 10000 : 0));
    assert.equal(r.deposits, mode === 'compound' ? 10000 : 20000);
    assert.equal(r.log[0].held, mode === 'reset' ? 2 : 5);
    assert.equal(r.log[0].pnl, r.net);
    assert.equal(r.curve.at(-1).net, r.net);
    assert.equal(r.cash, feb.end);
    assert.ok(r.fees > 0);
  }
});
test('position caps, ranking, combined risk and available cash', () => {
  const f = fixture(8);
  const r = simulate(f, 10000, 'compound');
  const fills = r.log.filter((p) => p.qty);
  assert.equal(r.log.at(-1).rank, 1);
  assert.ok(fills.length > 0 && fills.length <= 4);
  assert.ok(fills.every((p) => p.risk <= 100 && p.invested <= 2500 && Number.isInteger(p.qty)));
  assert.ok(fills.reduce((a, p) => a + p.risk, 0) <= 300);
  assert.ok(fills.reduce((a, p) => a + p.invested, 0) <= 10000);
  assert.ok(r.log.every((p) => p.reason));
  assert.equal(simulate(f, 100, 'add').log[0].status, 'Skipped');
});
test('ambiguous candle stops first and missing next session is flagged', () => {
  const f = fixture();
  f.books.get('S0').set(sessions[1], { ...bar, h: 120, l: 91 });
  const stopped = simulate(f, 10000, 'compound').log[0];
  assert.ok(stopped.pnl < 0 && stopped.held === 1);
  f.books.get('S0').delete(sessions[1]);
  const r = simulate(f, 10000, 'compound');
  assert.equal(r.partial, true);
  assert.equal(r.log[0].status, 'Missing');
});
test('actual scanner rules reject failed volume and ignore future candles', () => {
  const bars = Array.from({ length: 260 }, (_, i) => {
    const c = 100 + i * 0.1;
    return {
      t: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
      o: c,
      c,
      h: c + 1.3,
      l: c - 1.3,
      v: 100000,
    };
  });
  const d = '2024-10-01';
  const trigger = { t: d, o: 127, c: 128, h: 129, l: 126, v: 500000 };
  const plan = () => prepare([{ symbol: 'S', date: d }], new Map([['S', bars]]), '2024-10-31').plans[0];
  bars.push(trigger);
  const p = plan();
  assert.equal(p.checks.length, 8);
  assert.ok(p.factors);
  bars.push({ ...trigger, t: '2024-10-02', v: 10000000 });
  assert.deepEqual(plan(), p);
  trigger.v = 100;
  assert.match(plan().reject, /Volume/);
});

import { replayReport } from '../src/utils/replayReport.js';

test('historical report separates estimated costs, fees and deposits', () => {
  for (const mode of ['compound', 'reset', 'add']) {
    const result = simulate(fixture(), 10000, mode);
    const report = replayReport(result);
    const p = result.log[0];
    assert.equal(report.reconciled, true);
    assert.equal(report.gross, (bar.c - bar.o) * p.qty);
    assert.equal(report.doubleCosts, Number((report.gross - 2 * report.costs).toFixed(2)));
    assert.equal(report.coverage, 100);
    assert.equal(report.periods.length, 0);
  }
});

test('coverage counts missing signals separately from rule failures and stale positions', () => {
  const input = fixture(2);
  input.through = '2025-03-31';
  input.books.get('S0').delete(sessions[2]);
  input.plans.push({ date, symbol: 'S2', missing: 'Signal candle unavailable' });
  input.plans.push({ date, symbol: 'S3', reject: 'Volume' });
  const result = simulate(input, 10000, 'compound');
  const report = replayReport(result);
  assert.equal(report.coverage, 50);
  assert.equal(report.included, 2);
  assert.equal(report.issues.length, 2);
  assert.equal(report.periods[0].count, 4);
  assert.equal(report.periods[1].from, '2025-03');
  assert.equal(report.periods[1].count, 0);
  assert.equal(replayReport({ ...result, net: result.net + 10 }).reconciled, false);
});

test('steady filter excludes the signal day and rejects a one-jump rally', () => {
  const bars = Array.from({ length: 64 }, (_, i) => ({ c: 100 + i * 0.1 }));
  const steady = continuity([...bars, { c: 1 }]);
  assert.equal(steady.pass, true);
  assert.equal(steady.up, 63);
  assert.deepEqual(steady, continuity([...bars, { c: 100000 }]));
  assert.equal(continuity(bars), null);
  const jump = Array.from({ length: 64 }, (_, i) => ({ c: i < 50 ? 100 + i / 100 : 130 - (i - 50) }));
  const r = continuity([...jump, { c: 200 }]);
  assert.ok(r.up > r.down && r.remaining < 0 && !r.pass);
});

test('net reward uses actual gap fill and fees, never future exit price', () => {
  const f = fixture();
  const triggerBar = f.books.get('S0').get(sessions[1]);
  Object.assign(triggerBar, { o: 103, l: 102, h: 104, c: 103 });
  const plan = simulate(f, 10000, 'reset', 'costs').log[0];
  assert.ok(plan.netReward > 0 && plan.netReward < plan.netLoss);
  assert.equal(plan.status, 'Skipped');
  triggerBar.h = 150;
  assert.equal(simulate(f, 10000, 'reset', 'costs').log[0].status, 'Skipped');
  assert.equal(simulate(f, 10000, 'reset', 'original').log[0].status, 'Closed');
});

test('comparisons isolate filter decisions across funding modes', () => {
  const f = fixture();
  f.plans[0].continuity = { pass: false, up: 25, down: 38, remaining: 0.02 };
  const before = structuredClone(f);
  for (const mode of ['reset', 'compound', 'add']) {
    for (const variant of Object.keys(variants)) {
      const run = simulate(f, 10000, mode, variant);
      assert.equal(
        run.log[0].status,
        variants[variant].steady || variants[variant].nr7 || variants[variant].consensus
          ? 'Skipped'
          : mode !== 'reset' && ['runner', 'retest'].includes(variant)
            ? 'Open'
            : 'Closed',
      );
      assert.equal(replayReport(run).reconciled, true);
    }
    assert.deepEqual(simulate(f, 10000, mode), simulate(f, 10000, mode, 'original'));
  }
  assert.deepEqual(f, before);
  assert.throws(() => simulate(f, 10000, 'reset', 'unknown'), RangeError);
});

test('ATR runner uses T2 as a screen and only moves the stop for later sessions', () => {
  const f = fixture();
  const book = f.books.get('S0');
  Object.assign(book.get(sessions[1]), { h: 125, c: 115 });
  Object.assign(book.get(sessions[2]), { o: 114, h: 116, c: 112, l: 109 });
  const p = simulate(f, 10000, 'compound', 'runner').log[0];
  assert.equal(p.held, 2);
  assert.equal(p.initialStop, 97);
  assert.equal(p.stop, 111);
  assert.equal(p.exit, 'Trailing stop hit');
  assert.equal(p.sold, 110.94);
  assert.equal(p.t1, 110);
  assert.equal(p.target, 120);
  book.get(sessions[2]).o = 109;
  assert.equal(simulate(f, 10000, 'compound', 'runner').log[0].exit, 'Gap below stop');
});

test('runner exits on session 15 and respects earlier monthly resets', () => {
  const f = fixture();
  for (let d = 6; d <= 19; d++) {
    const day = '2025-02-' + String(d).padStart(2, '0');
    f.sessions = [...f.sessions, day];
    f.books.get('S0').set(day, bar);
  }
  const p = simulate(f, 10000, 'compound', 'runner').log[0];
  assert.equal(p.held, 15);
  assert.equal(p.exitDate, f.sessions[15]);
  assert.equal(simulate(f, 10000, 'reset', 'runner').log[0].exit, 'Monthly reset');
});

test('retest needs a confirmed close, skips gaps and cancels invalidated signals', () => {
  const f = fixture();
  const run = () => simulate(f, 10000, 'compound', 'retest').log[0];
  const book = f.books.get('S0');
  const p = run();
  assert.equal(p.confirmed, sessions[1]);
  assert.equal(p.attempt, sessions[2]);
  assert.equal(p.stop, 98.51);
  assert.equal(p.fill, 100.05);
  book.get(sessions[2]).o = 99;
  assert.match(run().reason, /below the reclaimed/);
  book.get(sessions[1]).l = 96;
  assert.match(run().reason, /before retest/);
  for (const day of sessions.slice(1, 4)) Object.assign(book.get(day), { l: 99, c: 100 });
  assert.match(run().reason, /No close/);
  book.delete(sessions[2]);
  assert.equal(run().status, 'Missing');
});

test('NSE estimates distinguish delivery and intraday charges on each side', () => {
  for (const [key, expected] of [
    ['upstox', [24.79, 48.24, 1.25, 1.47]],
    ['zerodha', [1.19, 16.38, 0.42, 0.64]],
  ]) {
    const { fee } = feeModels[key];
    assert.deepEqual([fee(1000), fee(1000, true), fee(1000, false, true), fee(1000, true, true)], expected);
    const f = fixture();
    f.books.get('S0').get(sessions[1]).h = 115;
    const result = simulate(f, 10000, 'reset', 'original', key);
    const [p] = result.log;
    assert.equal(p.held, 1);
    assert.equal(
      p.fees,
      Number((fee(p.qty * p.fill, false, true) + fee(p.qty * p.sold, true, true)).toFixed(2)),
    );
    assert.equal(result.net, p.pnl);
    assert.equal(replayReport(result).withoutBestWin, 0);
    assert.ok(p.risk <= 100);
  }
  assert.throws(() => simulate(fixture(), 10000, 'reset', 'runner', 'bad'), RangeError);
});

test('changing fees recomputes entries and reconciles realized and open P&L', () => {
  const f = fixture(4);
  assert.ok(simulate(f, 10000, 'reset', 'runner', 'legacy').log.some((p) => p.qty));
  assert.ok(simulate(f, 10000, 'reset', 'runner', 'upstox').log.every((p) => !p.qty));
  for (const mode of ['reset', 'compound', 'add']) {
    for (const fees of Object.keys(feeModels)) {
      for (const variant of Object.keys(variants)) {
        const r = simulate(f, 25000, mode, variant, fees);
        const report = replayReport(r);
        assert.equal(report.reconciled, true);
        assert.equal(Number((report.realized + report.unrealized).toFixed(2)), r.net);
        assert.equal(r.curve.at(-1).net, r.net);
      }
    }
  }
});

test('NR7 ignores the confirmation candle for entry and screens the next trigger after fees', () => {
  const f = fixture();
  const book = f.books.get('S0');
  const run = () => simulate(f, 10000, 'compound', 'nr7').log[0];
  assert.equal(run().confirmed, sessions[1]);
  assert.equal(run().status, 'Skipped');
  Object.assign(book.get(sessions[2]), { o: 101, l: 100, h: 106, c: 104 });
  const p = run();
  assert.equal(p.entry, 102.1);
  assert.equal(p.attempt, sessions[2]);
  assert.equal(p.initialStop, 98.9);
  assert.equal(p.target, 108.1);
  assert.equal(p.t1, 105.1);
  assert.ok(p.qty && p.netReward >= p.netLoss);
  assert.ok(simulate(f, 10000, 'compound', 'nr7', 'upstox').log.every((p) => !p.qty));
  book.get(sessions[1]).c = 99;
  assert.match(run().reason, /Breakout failed/);
});

test('NR7 requires six strictly wider prior ranges, and never fills on incomplete history', () => {
  const f = fixture();
  f.plans[0].ranges[0] = 3;
  const run = () => simulate(f, 10000, 'compound', 'nr7').log[0];
  assert.match(run().reason, /No seven-session/);
  f.books.get('S0').delete(sessions[2]);
  assert.equal(run().status, 'Missing');
});

function gapFixture() {
  const f = fixture();
  f.plans[0].atr = 4;
  const prices = f.books.get('S0');
  for (const d of sessions.slice(2)) prices.set(d, { ...bar, o: 102.2, l: 101.6, h: 104, c: 103 });
  return f;
}
const gapRun = (input, bps = 5) => simulate(input, 10000, 'compound', 'nr7Gap', 'upstox', bps);

test('NR7 gap cannot enter on an intraday high, chase T1, or enter before confirmation', () => {
  const f = gapFixture();
  const day = f.books.get('S0').get(sessions[2]);
  day.o = 102;
  day.h = 140;
  const [miss] = gapRun(f).log;
  assert.equal(miss.attempt, sessions[2]);
  assert.equal(miss.confirmed, sessions[1]);
  assert.equal(miss.status, 'Skipped');
  assert.match(miss.reason, /below NR7/);
  day.o = 108.1;
  assert.match(gapRun(f).log[0].reason, /already reached T1/);
  day.o = 108;
  assert.match(gapRun(f, 50).log[0].reason, /slippage reached T1/);
  f.books.get('S0').delete(sessions[1]);
  assert.equal(gapRun(f).log[0].status, 'Missing');
});

test('NR7 gap sizes the opening stop with full Upstox delivery costs and respects risk under adverse fills', () => {
  const f = gapFixture();
  const before = structuredClone(f);
  const p = gapRun(f).log[0];
  assert.equal(p.status, 'Open');
  assert.equal(p.initialStop, 101.2);
  assert.equal(p.rangeStop, 98.9);
  assert.equal(p.fill, 102.25);
  assert.ok(p.risk <= 100 && p.risk > 70.8 && p.invested <= 2500 && p.netReward >= p.risk);
  const delayed = gapRun(f, 50).log[0];
  assert.ok(delayed.fill > p.fill && (!delayed.qty || delayed.qty < p.qty));
  assert.deepEqual(f, before);
  assert.throws(() => gapRun(f, -1), RangeError);
  assert.throws(() => gapRun(f, NaN), RangeError);
});

test('NR7 gap distinguishes estimated liquidation, same-day fees and realized delivery results', () => {
  const f = gapFixture();
  const r = gapRun(f),
    p = r.log[0];
  const report = replayReport(r);
  const sale = Number((p.mark * 0.9995).toFixed(2)) * p.qty;
  const fees = feeModels.upstox.fee(sale, true);
  assert.equal(report.netAfterExit, Number((sale - fees - p.invested).toFixed(2)));
  assert.equal(report.realized, 0);
  assert.equal(r.openExitCost, p.exitCost);
  const book = f.books.get('S0');
  book.get(sessions[3]).l = 100;
  const overnight = gapRun(f);
  assert.equal(overnight.log[0].held, 2);
  assert.equal(overnight.net, -p.risk);
  assert.equal(overnight.openExitCost, 0);
  book.get(sessions[2]).l = 100;
  const sameDay = gapRun(f);
  assert.equal(sameDay.log[0].held, 1);
  assert.ok(sameDay.fees < overnight.fees);
  assert.equal(replayReport(sameDay).netAfterExit, sameDay.net);
  assert.equal(sameDay.cash, 10000 + sameDay.net);
});

const consensus = (f) => simulate(f, 10000, 'compound', 'consensus', 'upstox');

test('multi-horizon trend ends before the breakout and represents a single vote', () => {
  const past = Array.from({ length: 128 }, (_, i) => ({ c: 100 + i }));
  const prior = trendReturns(past);
  assert.deepEqual(prior, [226 / 205 - 1, 226 / 163 - 1, 226 / 100 - 1]);
  past.at(-1).c = 1;
  assert.deepEqual(trendReturns(past), prior);
  assert.equal(trendReturns(past.slice(1)), null);
  const f = gapFixture();
  f.plans[0].ranges.fill(1);
  const p = consensus(f).log[0];
  assert.equal(p.votes.count, 1);
  assert.equal(p.status, 'Skipped');
  assert.equal(p.qty, undefined);
});

test('two votes on the same completed candle qualify only the following open', () => {
  const f = gapFixture();
  const initial = structuredClone(f);
  const [p] = consensus(f).log;
  assert.equal(p.votes.count, 2);
  assert.ok(p.votes.narrow && p.votes.momentum && !p.votes.pullback);
  assert.equal(p.confirmed, sessions[1]);
  assert.equal(p.attempt, sessions[2]);
  assert.ok(p.qty > 0 && p.risk <= 100 && p.netReward >= p.risk);
  assert.deepEqual(f, initial);
  f.books.get('S0').get(sessions[2]).o = 102;
  f.books.get('S0').get(sessions[3]).h = 180;
  const [skip] = consensus(f).log;
  assert.equal(skip.status, 'Skipped');
  assert.equal(skip.confirmed, p.confirmed);
  assert.deepEqual(skip.votes, p.votes);
  assert.match(skip.reason, /below confirmation/);
});

test('falling price and lower volume can confirm momentum without NR7, and all three votes buy just once', () => {
  const f = gapFixture();
  f.plans[0].ranges.fill(1);
  const b = f.books.get('S0').get(sessions[1]);
  Object.assign(b, { c: 100.5, v: 200000 });
  let p = consensus(f).log[0];
  assert.ok(p.qty && p.votes.pullback && !p.votes.narrow);
  f.plans[0].ranges.fill(5);
  f.plans.push(structuredClone(f.plans[0]));
  const r = consensus(f);
  assert.equal(r.log[0].votes.count, 3);
  assert.equal(r.log.filter((x) => x.qty).length, 1);
  assert.equal(r.log[1].reason, 'Already holding this stock');
  assert.equal(r.net, r.log[0].pnl);
  f.plans[0].trend = [-0.1, 0.1, 0.2];
  p = consensus(f).log[0];
  assert.ok(p.qty && !p.votes.momentum && p.votes.count === 2);
});

test('consensus never treats missing inputs or invalidated breakouts as a buy', () => {
  const f = gapFixture();
  f.plans[0].trend = null;
  assert.equal(consensus(f).log[0].status, 'Missing');
  f.plans[0].trend = [0.1, 0.1, 0.1];
  f.books.get('S0').get(sessions[1]).l = 96;
  assert.equal(consensus(f).log[0].status, 'Skipped');
  f.books.get('S0').delete(sessions[1]);
  assert.equal(consensus(f).log[0].status, 'Missing');
});

test('NSE replay respects the whole five-month funding window, market lots and trade-for-trade restrictions', () => {
  const f = fixture();
  f.start = '2024-10-01';
  f.plans[0].lot = 10;
  const result = simulate(f, 10000, 'reset');
  assert.equal(result.months.length, 5);
  assert.equal(result.deposits, 50000);
  assert.equal(result.log[0].qty, 20);
  f.plans[0].lot = 250;
  assert.match(simulate(f, 10000, 'compound').log[0].reason, /One lot/);
  f.plans[0].segment = 'BE';
  assert.match(simulate(f, 10000, 'compound').log[0].reason, /Trade-for-trade/);
});
