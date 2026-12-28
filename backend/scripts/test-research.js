'use strict';
const assert = require('node:assert/strict');
const core = require('../src/engine/strategyCore');
const {runBacktest} = require('../src/engine/backtester');
const prices = Array.from({length:205},(_,i)=>({
  date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),high:101,low:99,close:100,open:100
}));
const original=core.evaluate;
try {
  for(const exit of [false,true]) {
    core.evaluate = (_,values)=>({signal:values.length===201?'BUY':exit?'SELL':'HOLD',confidence:1});
    const {summary,trades,equityCurve}=runBacktest({symbol:'TEST',prices,strategy:'TREND_FOLLOWING',initialCapital:100000});
    assert.equal(trades.length,1);
    assert.ok(equityCurve.every(v=>v>98000));
    assert.equal(+equityCurve.at(-1).toFixed(2),summary.finalCapital);
    assert.equal(+(summary.finalCapital-100000).toFixed(2),trades[0].pnl);
  }
} finally {core.evaluate=original;}
console.log('Backtest open value, exit costs and final balance passed');
const signal=require('../src/engine/signalEngine').computeSignal('FLAT',Array(80).fill(2492.4));
assert.equal(signal.rsi,null);
assert.equal(signal.components.ma,'flat');
assert.equal(signal.score,0);
