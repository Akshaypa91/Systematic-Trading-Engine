// Offline account-view, paper equity and signal-window regression tests.
'use strict';
const assert = require('node:assert/strict');
function stub(path, exports) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename:id, loaded:true, exports };
}
process.env.UPSTOX_SANDBOX = 'true';
process.env.UPSTOX_SANDBOX_TOKEN = 'sandbox-test';
process.env.UPSTOX_SANDBOX_BASE = 'https://api-sandbox.upstox.com/v2';
const calls = [];
stub('axios', { get: async (url, options) => {
  calls.push([url,options.headers.Authorization]);
  const data = url.endsWith('retrieve-all') ? [
    {order_id:'123', status:'open', quantity:10, filled_quantity:2, trading_symbol:'ABC'},
  ] : [];
  return {data:{data}};
}});
stub('../src/config/logger', {warn(){},debug(){}});
stub('../src/services/upstoxAuth', {isOwnedBy:id=>id===7,getAccessToken:()=> 'owner-test'});
stub('../src/config/database', {query:async()=>[[{id:42,sandbox:1,status:'placed',broker_order_id:'123'}]]});
const service = require('../src/services/liveTradingService');
const pnl = require('../src/utils/pnlCalculator');

async function test() {
  const account = {accountView:true};
  await service.getPositions(7,account);
  await service.getHoldings(7);
  const book = await service.getOrders(7,account);
  assert.equal(book.synced,true);
  assert.equal(book.data.length,2);
  assert.equal(book.data[0].status,'PENDING');
  assert.equal(book.data[1].status,'PARTIAL');
  assert.ok(book.data.every(o=>!o.cancellable));
  await assert.rejects(service.getPositions(8,account), {code:'BROKER_AUTH'});
  for(const [url,token] of calls) {
    assert.ok(url.startsWith('https://api.upstox.com/v2/'));
    assert.equal(token,'Bearer owner-test');
  }
  await service.getPositions(7);
  assert.deepEqual(calls.at(-1),['https://api-sandbox.upstox.com/v2/portfolio/short-term-positions','Bearer sandbox-test']);
  const position = pnl.enrichPositionsWithPnL({TCS:{entryPrice:2143.16,qty:100}},{TCS:2492.4});
  const summary = pnl.calcPortfolioSummary(position,788745,1000000);
  assert.equal(summary.totalValue,1037985);
  assert.equal(summary.totalPnL,37985);
  assert.equal(summary.realizedPnL,3061);
  assert.equal(summary.totalPnLPct,3.8);

  stub('../src/data/dataStore',{getRecentPrices:async()=>Array.from({length:80},()=>({close:100}))});
  stub('../src/data/liveDataFeed',{broadcastAll(){},broadcastToUser(){}});
  stub('../src/engine/signalEngine',{generateLiveSignal:async (symbol,history)=>{
    history.push(100);
    return {symbol,currentPrice:100,source:'LIVE',signal:'BUY',confidence:1};
  }});
  const sim = require('../src/engine/simulationEngine');
  Date.now = () => Date.parse('2026-12-28T05:00:00Z');
  sim.initUserPortfolio(7,10000);
  const timeout = setTimeout(()=>{throw new Error('Simulation ticks timed out')},5000);
  await new Promise(resolve=>{
    sim.on('tick',()=>{ if(sim.getStatus().tickCount===5){sim.stop();resolve();} });
    sim.start({watchlist:['TCS'], intervalMs:5});
  });
  assert.equal(sim.getPriceHistory('TCS').length,80);
  assert.equal(sim.getPortfolioState(7).equity,9999.5);
  assert.equal(sim.getEquityCurve(7).at(-1).equity,9999.5);
  Date.now = () => Date.parse('2026-12-28T12:30:00Z');
  sim.initUserPortfolio(8,10000);
  await new Promise(resolve=>{
    sim.on('tick',()=>{sim.stop();resolve();});
    sim.start({watchlist:['TCS'], intervalMs:5});
  });
  clearTimeout(timeout);
  assert.equal(sim.getLatestSignals(['TCS'])[0].source,'SESSION_CLOSED');
  assert.equal(sim.getPortfolioState(8).openPositionCount,0);
  console.log('Account isolation, order merge, equity and signal window passed');
}
test().catch(e=>{console.error(e);process.exit(1);});
