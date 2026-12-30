'use strict';

// Public daily data only. This module has no database or broker dependencies.
const axios = require('axios');

async function fetchDailyBars(symbol, start, to = Math.floor(Date.now() / 1000)) {
  const from = Date.parse(start) / 1000 - 86400;
  const res = await axios.get(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS`,
    {
      params: { period1: from, period2: to, interval: '1d', events: 'history' },
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      timeout: 15000,
    },
  );
  const r = res.data?.chart?.result?.[0];
  const ts = r?.timestamp || [];
  const q = r?.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i];
    if (c == null) continue; // Yahoo pads holidays with nulls
    bars.push({
      date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
      open: Number(q.open?.[i]),
      volume: Number(q.volume?.[i]),
      high: Number(q.high?.[i]),
      low: Number(q.low?.[i]),
      close: Number(c),
    });
  }

  return bars;
}

const histories = new Map();
const inflight = new Map();
async function replayBars(symbol, now = Date.now()) {
  if (!/^[A-Z0-9&._-]{1,40}$/.test(symbol)) throw new RangeError('Invalid NSE symbol');
  const ist = new Date(now + 330 * 60000);
  const end = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1);
  const key = symbol + ':' + end;
  if (histories.has(key)) return histories.get(key);
  if (inflight.has(key)) return inflight.get(key);
  const start = new Date(end - 1100 * 86400000).toISOString().slice(0, 10);
  const pending = fetchDailyBars(symbol, start, end / 1000)
    .then((bars) => {
      const candles = bars
        .filter((b) => Date.parse(b.date) < end)
        .map((b) => ({
          t: b.date,
          o: b.open,
          h: b.high,
          l: b.low,
          c: b.close,
          v: b.volume,
        }));
      const data = { source: 'YAHOO', candles };
      if (candles.length) {
        if (histories.size >= 500) histories.delete(histories.keys().next().value);
        histories.set(key, data);
      }
      return data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, pending);
  return pending;
}

module.exports = { fetchDailyBars, replayBars };
