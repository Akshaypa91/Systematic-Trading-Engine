'use strict';
const assert = require('node:assert/strict');
const axios = require('axios');
const { replayBars } = require('../src/services/swingHistory');
let calls = 0;
axios.get = async (url, config) => {
  calls++;
  assert.equal(url, 'https://query1.finance.yahoo.com/v8/finance/chart/M%26M.NS');
  assert.equal(config.params.period2, Date.parse('2026-12-01') / 1000);
  return {
    data: {
      chart: {
        result: [
          {
            timestamp: ['2026-11-30', '2026-12-01'].map((d) => Date.parse(d) / 1000),
            indicators: {
              quote: [{ open: [5, 7], high: [7, 8], low: [4, 5], close: [6, 7], volume: [12, 20] }],
            },
          },
        ],
      },
    },
  };
};
async function run() {
  const now = Date.parse('2026-11-30T18:30Z');
  await assert.rejects(replayBars('Bad/Path', now), RangeError);
  const request = () => replayBars('M&M', now);
  const [a, b] = await Promise.all([request(), request()]);
  assert.equal(a, b);
  assert.deepEqual(a.candles, [{ t: '2026-11-30', o: 5, h: 7, l: 4, c: 6, v: 12 }]);
  await request();
  assert.equal(calls, 1);
  console.log('Historical data cutoff, encoding, caching and concurrent requests passed');
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
