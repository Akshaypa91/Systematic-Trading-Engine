import test from 'node:test';
import assert from 'node:assert/strict';
import { candidate, performance, runParameters, signalSource } from '../src/utils/research.mjs';

test('classify threshold crossings and missing data without treating null as zero',()=>{
  assert.equal(candidate({rsi:null,zScore:0}),'HOLD');
  assert.equal(candidate({rsi:0}),'BUY');
  assert.equal(candidate({zScore:1.51}),'SELL');
  assert.equal(candidate({rsi:32,zScore:2}),'MIXED');
  assert.equal(candidate({}),null);
});
test('count changes between IST days, not ticks',()=>{
  const a={t:'2026-12-28T18:15:00Z',equity:100};
  const b={t:'2026-12-28T18:29:00Z',equity:80};
  const c={t:'2026-12-28T18:30:00Z',equity:100};
  assert.deepEqual(performance([a,b]).returns,[]);
  const result=performance([c,b,a]);
  assert.equal(result.returns.length,1);
  assert.equal(result.returns[0].change,25);
  assert.equal(Math.round(result.drawdown),-20);
});
test('convert displayed percentages just once',()=>{
  const params=runParameters({symbol:'TCS',initialCapital:'1000000',stopLossPct:'2',takeProfitPct:'4',riskPerTrade:'0.5'});
  assert.equal(params.stopLossPct,.02);
  assert.equal(params.takeProfitPct,.04);
  assert.equal(params.riskPerTrade,.005);
});
test('distinguish feed connectivity from signal freshness',()=>{
  const signal={source:'LIVE',timestamp:'2026-12-28T05:00:00Z'};
  assert.equal(signalSource(signal,Date.parse(signal.timestamp)),'LIVE');
  assert.equal(signalSource(signal,Date.parse(signal.timestamp)+61000),'STALE');
  assert.equal(signalSource(signal,Date.parse('2026-12-28T12:42:00Z')),'SESSION_CLOSED');
});

test('swing sizing respects capital and stop budget independently', async () => {
  const { evaluateSwing } = await import('../src/utils/swingStrategy.js');
  const bars = Array.from({length:260}, () => ({h:102,l:99.9,c:100,v:500000}));
  for (const riskPct of [0.25, 5]) {
    const {levels} = evaluateSwing(bars,{capital:10000,riskPct});
    assert.ok(levels.qty > 0);
    assert.ok(levels.qty * levels.entry <= 10000);
    assert.ok(levels.risk <= 10000 * riskPct / 100);
    assert.equal(levels.qty, Math.floor(Math.min(10000 / levels.entry, levels.budget / (levels.entry - levels.sl))));
  }
});
