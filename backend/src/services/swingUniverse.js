'use strict';

const axios = require('axios');
const { gunzipSync } = require('node:zlib');

const url = 'https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz';
const stockSeries = new Set(['EQ', 'BE', 'BZ', 'SM', 'ST', 'SZ', 'IT']);
let cached, pending;

function parseMaster(rows) {
  const equities = new Map();
  for (const row of rows) {
    const series = row.instrument_type || row.instrumentType;
    const symbol = row.trading_symbol || row.tradingsymbol;
    const key = row.instrument_key || row.instrumentKey;
    if ((row.segment || row.exchange_segment) !== 'NSE_EQ' || !stockSeries.has(series) || !symbol || !key)
      continue;
    equities.set(symbol, {
      symbol,
      key,
      series,
      lot: Math.max(1, Number(row.lot_size) || 1),
      fund: row.isin?.startsWith('INF') || false,
    });
  }
  return [...equities.values()];
}

async function nseEquities() {
  if (cached?.until > Date.now()) return cached.list;
  if (!pending) {
    pending = axios
      .get(url, { responseType: 'arraybuffer', timeout: 30000 })
      .then(({ data }) => {
        const list = parseMaster(JSON.parse(gunzipSync(Buffer.from(data)).toString('utf8')));
        if (list.filter((item) => item.series === 'EQ').length <= 100)
          throw new Error('Incomplete NSE master');
        cached = { list, until: Date.now() + 86400000 };
        return list;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

// Do not substitute the scanner's small offline fallback for the full market.
async function replayUniverse() {
  return (await nseEquities())
    .filter((item) => !item.fund)
    .map(({ symbol, series, lot }) => ({ symbol, series, lot }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}
module.exports = { nseEquities, replayUniverse, parseMaster };
