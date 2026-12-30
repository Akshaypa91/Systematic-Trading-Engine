'use strict';
const assert = require('node:assert/strict');
const { parseMaster } = require('../src/services/swingUniverse');
const history = require('../src/services/swingHistory');
const bars = Array.from({ length: 260 }, (_, i) => {
  const c = 100 + i / 10;
  return {
    t: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
    o: c,
    h: c + 1.3,
    l: c - 1.3,
    c,
    v: 100000,
  };
});
const breakout = { t: '2025-10-01', o: 127, c: 128, h: 129, l: 126, v: 500000 };
let active = 0,
  peak = 0,
  calls = 0;
history.replayBars = async (symbol) => {
  calls++;
  active++;
  peak = Math.max(peak, active);
  await new Promise((r) => setTimeout(r, 2));
  active--;
  if (symbol === 'MISS') throw new Error('no history');
  if (symbol === 'BUSY') throw Object.assign(new Error(), { response: { status: 429 } });
  return { candles: symbol === 'M&M' ? [...bars, breakout] : bars };
};
const { screen, replayBatch, windowFor } = require('../src/services/swingReplay');
async function main() {
  const master = ['EQ', 'SM', 'BE', 'BZ', 'ST', 'SZ', 'IT', 'SG', 'N1'].map((series) => ({
    segment: 'NSE_EQ',
    instrument_type: series,
    trading_symbol: 'SYM' + series,
    instrument_key: 'NSE_EQ|' + series,
    lot_size: series === 'SM' ? 500 : 1,
  }));
  const list = parseMaster([
    ...master,
    master[0],
    { ...master[0], segment: 'NSE_FO', trading_symbol: 'FUT' },
  ]);
  assert.equal(list.length, 7);
  assert.equal(list.find((x) => x.series === 'SM').lot, 500);
  const now = Date.parse('2025-10-31T18:30Z');
  const window = windowFor(now);
  assert.deepEqual(window, { from: '2025-06-01', through: '2025-10-31' });
  assert.equal(windowFor(now - 1).through, '2025-09-30');
  assert.equal(screen('SMALL', [breakout], window).short, true);
  assert.deepEqual(screen('X', [...bars, breakout], windowFor(now - 1)).dates, []);
  // Equal to the prior high qualifies. An older high outside 252 bars is ignored.
  const highs = bars.map(b => ({ ...b }));
  highs[0].h = 150;
  highs.at(-2).h = breakout.c;
  assert.deepEqual(screen('X', [...highs, breakout], window).dates, [breakout.t]);
  highs.at(-2).h += 0.01;
  assert.deepEqual(screen('X', [...highs, breakout], window).dates, []);
  const query = {
    symbols: ['M&M', 'M&M', 'MISS', ...Array.from({ length: 22 }, (_, i) => 'S' + i)].join(','),
  };
  const { records } = await replayBatch(query, now);
  assert.equal(records.length, 24);
  assert.equal(peak, 6);
  assert.deepEqual(records[0].dates, ['2025-10-01']);
  assert.ok(records[1].unavailable);
  assert.deepEqual(records[2].bars, []);
  await replayBatch(query, now);
  assert.equal(calls, 25);
  const full = await replayBatch({ symbols: 'S0', full: '1' }, now);
  assert.equal(full.records[0].bars.length, 260);
  const later = Date.parse('2026-09-01T03:00Z');
  assert.equal((await replayBatch({ symbols: 'S0' }, later)).records[0].unavailable, true);
  assert.equal((await replayBatch({ symbols: 'S0', full: '1' }, later)).records[0].bars.length, 260);
  await assert.rejects(replayBatch({ symbols: 'BAD/PATH' }, now), RangeError);
  await assert.rejects(replayBatch({ symbols: query.symbols + ',OVER' }, now), RangeError);
  assert.equal((await replayBatch({ symbols: 'BUSY' }, now)).records[0].throttled, true);
  console.log('NSE master, signal screening, batch cache, concurrency and throttling passed');
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
