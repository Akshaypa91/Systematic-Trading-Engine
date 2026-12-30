'use strict';
// Offline benchmark. Simulated I/O only, no broker credentials or DB.
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { performance } = require('node:perf_hooks');
function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename:id, loaded:true, exports };
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const universe = Array.from({length:2400}, (_,i) => ({
  segment:'NSE_EQ', instrument_type:'EQ', trading_symbol:'S'+i, instrument_key:'NSE_EQ|'+i,
}));
const master = zlib.gzipSync(JSON.stringify(universe));
const bars = Array.from({length:260}, (_,i) => {
  const price = 100 + i * .1;
  return [new Date(Date.UTC(2025,0,i+1)).toISOString(),price,price+1.3,price-1.3,price,100000];
});
bars.push(['2025-10-01',127,129,126,128,500000]);
bars.reverse();
const histories = [], writes = [];
let active = 0, peak = 0, quotes = 0, firstHistory, lastQuote;
stub('../src/config/logger',{info(){},warn(){},error:console.error});
stub('../src/services/upstoxAuth',{getAccessToken:()=> 'test'});
stub('../src/config/database',{query:async (sql,params)=>{
  if (sql.includes('INSERT')) {writes.push(params); await wait(10);}
  return [[]];
}});
stub('axios',{get:async url=>{
  if (url.includes('NSE.json')) return {data:master};
  peak = Math.max(peak, ++active);
  try {
    if (url.includes('market-quote')) {
      quotes++;
      await wait(80);
      lastQuote = performance.now();
      const data = {};
      for (const key of new URL(url).searchParams.get('instrument_key').split(',')) {
        const i = Number(key.split('|')[1]);
        if (i===1) continue; // missing quote requires full check
        data[key] = {last_price:i%20===0 ? 128 : 49,net_change:2,volume:500000};
      }
      return {data:{data}};
    }
    firstHistory ??= performance.now();
    const key = decodeURIComponent(url.split('/day/')[0].split('/').pop());
    histories.push(key);
    await wait(100);
    return {data:{data:{candles:bars}}};
  } finally { active--; }
}});
const scan = require('../src/services/swingScanService');
async function main() {
  const start = performance.now();
  await scan.runScan();
  assert.equal((await scan.runScan()).started,false);
  let done = 0;
  while (scan.getState().running) {
    const state = scan.getState();
    assert.ok(state.done >= done && state.done <= state.total);
    done = state.done;
    assert.ok(performance.now()-start < 30000);
    await wait(10);
  }
  const state = scan.getState();
  console.log({ms:Math.round(performance.now()-start),firstHistoryMs:Math.round(firstHistory-start),
    overlap:firstHistory < lastQuote,peak,quotes,histories:histories.length,hits:state.hits.length,writes:writes.length});
  assert.ok(firstHistory < lastQuote, 'history should start before all quotes finish');
  assert.equal(writes.length,2);
  assert.equal(writes.flat().length,121 * 10);
  assert.equal(state.error,null);
  assert.equal(state.done,universe.length);
  assert.equal(state.errors,0);
  assert.equal(quotes,12);
  assert.ok(peak <= 6);
  const expected = universe.filter((_,i)=>i===1 || i%20===0);
  assert.deepEqual(histories.sort(),expected.map(x=>x.instrument_key).sort());
  assert.deepEqual(state.hits.map(x=>x.symbol).sort(),expected.map(x=>x.trading_symbol).sort());

  // Failed quote batches must still receive full checks. A throttled history
  // gets one retry, and an empty history must be counted as unavailable.
  let retries = 0, attempts = 0;
  require('axios').get = async url => {
    if (url.includes('market-quote')) {
      const keys = new URL(url).searchParams.get('instrument_key').split(',');
      if (keys[0] === 'NSE_EQ|0') throw new Error('mock outage');
      return {data:{data:Object.fromEntries(keys.map(k=>[k,{last_price:40,volume:100,net_change:0}]))}};
    }
    attempts++;
    if (url.includes('%7C0/day/') && !retries++) {
      throw Object.assign(new Error('rate limit'),{response:{status:429,headers:{'retry-after':'0.01'}}});
    }
    return {data:{data:{candles:url.includes('%7C1/day/') ? [] : bars}}};
  };
  await scan.runScan();
  while (scan.getState().running) {
    assert.ok(performance.now()-start < 30000);
    await wait(10);
  }
  assert.equal(attempts,201);
  assert.equal(scan.getState().errors,1);
  assert.equal(scan.getState().hits.length,199);
  assert.equal(scan.getState().done,2400);
  console.log('Failed quote batch, throttled retry and missing history passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
