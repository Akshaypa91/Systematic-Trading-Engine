import test from 'node:test';
import assert from 'node:assert/strict';
import { loadHistories, loadUniverse } from '../src/utils/replayCache.js';

const through = '2026-11-30';
const symbols = Array.from({ length: 108 }, (_, i) => 'SYM' + i);
function provider(source) {
  const requests = [];
  const options = {
    source,
    symbols,
    through,
    full: true,
    request: async (_, query) => {
      requests.push(query.symbols.split(','));
      return {
        through,
        records: requests
          .at(-1)
          .map((symbol) => ({ symbol, dates: [], bars: query.full === '1' ? [{ t: through }] : [] })),
      };
    },
  };
  return { requests, options };
}

test('saved and market universes share histories, dedupe tickers, and resume missing batches', async () => {
  const { requests, options } = provider('refresh');
  const [a, b] = await Promise.all([loadHistories(options), loadHistories(options)]);
  assert.equal(a.results.size, 108);
  assert.equal(b.results.size, 108);
  assert.equal(requests.length, 5);
  assert.equal((await loadHistories(options)).cached, 108);
  const extra = await loadHistories({ ...options, full: false, symbols: [...symbols, 'M&M', 'M&M'] });
  assert.equal(extra.cached, 108);
  assert.deepEqual(requests.at(-1), ['M&M']);
  assert.equal(requests.length, 6);
  assert.equal((await loadHistories({ ...options, full: false, symbols: ['M&M'] })).cached, 1);
  // An empty market screen cannot substitute for a saved signal's prices.
  assert.equal((await loadHistories({ ...options, symbols: ['M&M'] })).cached, 0);
});

test('trimmed market candles do not replace a saved signal’s longer history', async () => {
  const { options } = provider('trimmed');
  const first = { ...options, symbols: ['X'] };
  await loadHistories({
    ...first,
    full: false,
    request: async () => ({
      through,
      records: [{ symbol: 'X', windowed: true, bars: [{ t: through }], dates: [through] }],
    }),
  });
  assert.equal((await loadHistories({ ...first, full: false })).cached, 1);
  assert.equal((await loadHistories(first)).cached, 0);
  assert.equal((await loadHistories(first)).cached, 1);
});

test('new IST month replaces prior records and rejects wrong server cutoff', async () => {
  const { options } = provider('month');
  await loadHistories(options);
  const next = { ...options, through: '2026-12-31' };
  await assert.rejects(loadHistories(next), /cutoff mismatch/);
  const fresh = await loadHistories({
    ...next,
    request: async (...args) => ({ ...(await options.request(...args)), through: next.through }),
  });
  assert.equal(fresh.cached, 0);
  assert.equal((await loadHistories(next)).cached, 108);
});

test('interrupted work retains finished batches and rate limited stocks are retried', async () => {
  const { options, requests } = provider('interrupted');
  const r = await loadHistories({ ...options, cancelled: () => requests.length >= 2 });
  assert.equal(r.results.size, 48);
  const throttled = await loadHistories({
    ...options,
    request: async (...args) => {
      const response = await options.request(...args);
      response.records[0].throttled = true;
      return response;
    },
  });
  assert.equal(throttled.throttled, true);
  assert.equal(throttled.cached, 48);
  const resumed = await loadHistories(options);
  assert.equal(resumed.cached, 71);
  assert.equal(resumed.results.size, 108);
});

test('manual retry targets failed symbols only and master fetches coalesce', async () => {
  const { options, requests } = provider('retry');
  await loadHistories({
    ...options,
    request: async (...args) => {
      const r = await options.request(...args);
      r.records[0].unavailable = true;
      return r;
    },
  });
  assert.equal((await loadHistories(options)).cached, 108);
  const retried = await loadHistories({ ...options, retry: true });
  assert.equal(retried.cached, 103);
  assert.equal(requests.at(-1).length, 5);
  let calls = 0;
  const universe = () =>
    loadUniverse('stocks', async () => {
      calls++;
      return { stocks: [{ symbol: 'M&M' }] };
    });
  await Promise.all([universe(), universe()]);
  assert.equal((await universe())[0].symbol, 'M&M');
  assert.equal(calls, 1);
});

test('market replay overlaps two batches and keeps the same cache coverage', async () => {
  const { options, requests } = provider('pipeline');
  let active = 0, peak = 0;
  const market = {
    ...options,
    full: false,
    request: async (...args) => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      return options.request(...args);
    },
  };
  assert.equal((await loadHistories(market)).results.size, 108);
  assert.equal(peak, 2);
  assert.equal((await loadHistories(market)).cached, 108);
  assert.equal(requests.length, 5);
});
