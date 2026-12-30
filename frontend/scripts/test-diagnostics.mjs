import test from 'node:test';
import assert from 'node:assert/strict';
import { feedSummary, timingSummary } from '../src/utils/diagnostics.mjs';

test('REST ticks take precedence over a connected but idle provider socket', () => {
  const report = feedSummary({provider:'UPSTOX_REST', websocket:{connected:true,tickRate:0},
    restFeed:{running:true,tickRate:2,subscribed:['TCS'],missingSymbols:['TCS']}});
  assert.equal(report.active,true);
  assert.equal(report.feed.tickRate,2);
  assert.deepEqual(report.symbols,report.missing);
});
test('a disabled provider with no session never implies a live feed', () => {
  const report = feedSummary({provider:'NONE',brokerAuthenticated:false,websocket:{enabled:false}});
  assert.equal(report.active,false);
  assert.match(report.detail,/disconnected/);
});
test('idle polling is distinct from missing credentials', () => {
  const report = feedSummary({provider:'UPSTOX/FALLBACK',brokerAuthenticated:true,restFeed:{running:true,marketOpen:false}});
  assert.equal(report.active,false);
  assert.equal(report.title,'Market closed');
});
test('old partial totals are ignored and zero is a real measurement', () => {
  const breakdown = {signal_calc:3.71};
  const latency = {reaction:{breakdown,totalMs:3.71}};
  assert.equal(timingSummary(latency).total,null);
  breakdown.feed_age = 0;
  breakdown.order_place = 20;
  assert.equal(timingSummary(latency).total,23.71);
});
