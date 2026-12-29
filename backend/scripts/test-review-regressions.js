'use strict';
// Run in its own process. No external HTTP, DB, or credentials.
const assert = require('node:assert/strict');
function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
function response() {
  return {
    code: 200,
    status(n) { this.code = n; return this; },
    json(body) { this.body = body; return this; },
  };
}
const queries = [];
stub('../src/config/database', {query: async (sql, params) => {
  queries.push({sql, params});
  return [[]];
}});
stub('../src/config/logger', {debug(){}, info(){}, warn(){}, error(){}});
stub('../src/services/upstoxAuth', {getAccessToken: () => 'mock'});
stub('../src/config/symbols', {toUpstox: () => 'TEST'});
stub('../src/data/corporateActions', {adjustCandles: async (_, candles) => ({candles})});
const requests = [];
stub('axios', {create: () => ({}), get: async url => {
  requests.push(url);
  const close = url.includes('/intraday/') ? 102 : 101;
  return {data:{data:{candles:[['2026-01-05T09:15:00+05:30',100,103,99,close,200]]}}};
}});
async function main() {
  const journal = require('../src/controllers/tradeJournalController');
  const user = {userId: 23};
  for (const body of [{symbol:'A', notes:{}}, {symbol:'A', screenshotUrl:'javascript:bad'}, {symbol:'A',side:'bad'}]) {
    for (const handler of [journal.createJournal, journal.updateJournal]) {
      const res = response();
      await handler({user, body, params:{id:2}}, res);
      assert.equal(res.code, 400);
    }
  }
  assert.equal(queries.length, 0);
  const res = response();
  await journal.createJournal({user, body:{symbol:'A',tradeId:9}}, res);
  assert.equal(res.code, 404);
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql,/p.user_id = \?/);
  assert.deepEqual(queries[0].params,[9,23]);

  const market = require('../src/services/marketDataService');
  const daily = await market.getCandles('TEST',{interval:'day'});
  assert.equal(requests.length,1);
  assert.equal(daily.candles[0].c,101);
  const intraday = await market.getCandles('TEST',{interval:'30minute'});
  assert.equal(intraday.candles.length,1);
  assert.equal(intraday.candles[0].c,102);

  const minute = await market.getCandles('TEST',{interval:'1minute'});
  assert.equal(minute.candles[0].c,101);
  const chart = await market.getCandles('TEST',{interval:'1minute',includeToday:true});
  assert.ok(requests.at(-1).endsWith('/1minute'));
  assert.equal(chart.candles.length,1);
  assert.equal(chart.candles[0].c,102);

  await market.getCandles('TEST',{interval:'month',allHistory:true});
  assert.match(requests.at(-1),/\/month\/[^/]+\/1970-01-01$/);

  const axios = require('axios');
  const originalGet = axios.get;
  const dailyChart = await market.getCandles('TCS',{interval:'day',chart:true});
  assert.ok(requests.at(-1).includes('/v3/historical-candle/TEST/days/1/'));
  assert.equal(dailyChart.candles[0].c,101);
  axios.get = async url => url.includes('/v3/') ? {data:{data:{candles:[]}}} : originalGet(url);
  const fallback = await market.getCandles('TCS',{interval:'day',chart:true});
  assert.equal(fallback.candles.length,1);
  assert.ok(requests.at(-1).includes('/v2/historical-candle/TEST/day/'));
  axios.get = async () => { throw {response:{status:429}}; };
  const throttled = await market.getCandles('TCS',{interval:'day',chart:true});
  assert.match(throttled.error,/rate limit/);
  axios.get = originalGet;
  const {analyseSpread} = require('../src/services/crossExchangeSpread');
  assert.equal(analyseSpread(100,105,1.5),null);
  assert.equal(analyseSpread(100,Infinity,10),null);
  require('../src/utils/transactionCosts').roundTripCost = () => ({});
  assert.throws(() => analyseSpread(100,105,10), /unavailable/);

  const engine = require('../src/engine/intradayBacktester');
  const bars = Array.from({length:40},(_,i)=>({date:'2026-01-05T09:'+String(i+10),open:100+i,volume:100,close:100+i,low:100+i,high:100+i}));
  const strategy = require('../src/strategies/intradayScalper');
  strategy.generateSignal = () => ({signal:'BUY',target:200,stop:10});
  const result = engine.run({TEST:bars},{capitalPerTrade:50});
  assert.equal(result.totals.trades,0);
  assert.equal(result.perSymbol[0].buyHoldNet,0);
  assert.equal(engine.runSymbol(bars,{costBps:0}).trades[0].cost,0);
  stub('../src/data/dataStore', {});
  stub('../src/engine/backtester', {});
  stub('../src/engine/portfolioBacktester', {});
  const {runIntraday} = require('../src/controllers/backtestController');
  let calls = 0;
  market.getCandles = async () => {
    calls++;
    return {candles:Array(200).fill(daily.candles[0])};
  };
  for (const costBps of [-1, '', null, 'bad']) {
    const invalid = response();
    await runIntraday({body:{costBps}},invalid);
    assert.equal(invalid.code,400);
  }
  const valid = response();
  await runIntraday({body:{costBps:0,symbols:['abc',' ABC ']}},valid);
  assert.equal(valid.body.costBps,0);
  assert.equal(calls,1);
  const symbols = require('../src/config/symbols');
  symbols.allSymbols = () => ['TEST'];
  let histories = 0;
  require('axios').get = async url => {
    if (url.includes('NSE.json')) throw new Error('offline');
    if (url.includes('market-quote')) return {data:{data:{'NSE_EQ:TEST':{last_price:100,volume:500000}}}};
    histories++;
    return {data:{data:{candles:[]}}};
  };
  const scanner = require('../src/services/swingScanService');
  const starts = await Promise.all([scanner.runScan(),scanner.runScan()]);
  assert.deepEqual(starts.map(r => r.started), [true,false]);
  for (let i=0; i<100 && scanner.getState().running; i++) await new Promise(resolve => setTimeout(resolve,10));
  assert.equal(scanner.getState().running,false);
  assert.equal(histories,1);
  assert.equal(scanner.getState().errors,1);
  console.log('Journal ownership, candle intervals, spread costs and intraday limits passed');
}
main().catch(err => { console.error(err); process.exitCode = 1; });
