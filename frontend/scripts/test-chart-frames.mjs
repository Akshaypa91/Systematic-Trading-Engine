import test from 'node:test';
import assert from 'node:assert/strict';
import { chartBars } from '../src/utils/chartFrames.mjs';

const candle = (t, c = 100) => ({ t, o:c, h:c+2, l:c-2, c, v:5 });
test('5m candles sort, deduplicate and combine OHLCV at the session boundary', () => {
  const a = candle('2026-01-05T09:15:00+05:30');
  const b = candle('2026-01-05T03:49:00Z', 103);
  const bars = chartBars([b, a, a, candle('2026-01-05T09:20:00+05:30')], 5);
  assert.equal(bars.length, 2);
  assert.deepEqual(bars[0], {o:100,h:105,l:98,c:103,v:10,t:'2026-01-05 09:15',label:'01/05 09:15'});
});
test('hourly buckets start at 09:15 and reset each trading day', () => {
  const rows = ['05T09:15','05T09:45','05T10:15','05T15:15','06T09:15'].map(time => candle('2026-01-'+time+':00+05:30'));
  assert.deepEqual(chartBars(rows,60).map(b=>b.t),['2026-01-05 09:15','2026-01-05 10:15','2026-01-05 15:15','2026-01-06 09:15']);
  assert.equal(chartBars(rows,30).length,5);
  assert.equal(chartBars(rows).length,2);
});
test('weekly candles group Monday to Sunday across calendar years', () => {
  const rows = ['2025-12-31','2026-01-02','2026-01-05'].map((d,i)=>candle(d,100+i));
  const bars = chartBars(rows, undefined, 'week');
  assert.deepEqual(bars.map(b=>b.t), ['2025-12-29','2026-01-05']);
  assert.equal(bars[0].v,10);
  assert.equal(bars[0].c,101);
});
test('All keeps more than 100 months and aggregates daily fallback data', () => {
  const rows = Array.from({length:130},(_,i)=>candle(new Date(Date.UTC(2010,i,1)).toISOString()));
  rows.push(candle('2010-01-29',120));
  const bars = chartBars(rows, undefined, 'month');
  assert.equal(bars.length,130);
  assert.deepEqual(bars[0], {t:'2010-01',label:'2010-01',o:100,h:122,l:98,c:120,v:10});
});
