import test from 'node:test';
import assert from 'node:assert/strict';
import { chartBars, frames, readChartFrame, saveChartFrame } from '../src/utils/chartFrames.mjs';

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

import { loadHistory } from '../src/utils/chartHistory.mjs';

test('both chart defaults yield to the last selection for this account after reload', t => {
  const values = new Map();
  globalThis.window = { localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) } };
  t.after(() => { delete globalThis.window; });
  for (const frame of frames) {
    saveChartFrame('a', frame);
    assert.equal(readChartFrame('a', '30m'), frame);
    assert.equal(readChartFrame('a', '1D'), frame);
    assert.equal(readChartFrame('b', '1D').label, '1D');
  }
  saveChartFrame('a', { label: 'invalid' });
  assert.equal(readChartFrame('a', '30m').label, '30m');
  window.localStorage = null;
  saveChartFrame('a', frames[0]);
  assert.equal(readChartFrame('a', '1D').label, '1D');
});

test('empty intraday response never switches to daily candles', async () => {
  const result = await loadHistory({
    getCandles: async () => ({ data: { candles: [] } }),
  }, 'TCS', frames.find(f => f.label === '5m'));
  assert.deepEqual(result.bars, []);
  assert.match(result.error, /5m unavailable/);
});

test('empty daily response still uses stored daily prices', async () => {
  const result = await loadHistory({
    getCandles: async () => ({ data: { candles: [] } }),
    getStoredPrices: async () => ({ data: { data: [
      { date:'2026-07-30', open:'100', high:'104', low:'99', close:'102', volume:'45' },
    ] } }),
  }, 'TCS', { interval:'day' });
  assert.equal(result.source,'Stored');
  assert.equal(result.bars[0].t,'2026-07-30');
  assert.equal(result.bars[0].c,102);
});

test('provider error survives a failed stored-price request', async () => {
  const result = await loadHistory({
    getCandles: async () => ({data:{candles:[],error:'Rate limit'}}),
    getStoredPrices: async () => { throw Error('offline'); },
  },'TCS',{interval:'day'});
  assert.equal(result.error,'Rate limit');
  assert.equal(result.bars.length,0);
});

import { applyQuote, reconcileHistory } from '../src/utils/chartHistory.mjs';
const halfHour = { interval:'30minute', minutes:30 };
const current = {source:'Upstox',bars:chartBars([candle('2026-12-29T10:15:00+05:30',1222.7)],30)};
function receive(history, time, price, source = 'LIVE_UPSTOX') {
  const ts = '2026-12-29T' + time + '+05:30';
  return applyQuote(history, halfHour, {price, ts, source}, Date.parse(ts));
}
test('10:29 quote updates the 10:15 candle without losing previous extremes or volume', () => {
  const high = receive(current,'10:27:00',1230);
  const low = receive(high,'10:28:00',1210);
  const live = receive(low,'10:29:16',1222.90);
  assert.deepEqual(live.bars[0],{...current.bars[0],h:1230,l:1210,c:1222.90});
  assert.equal(current.bars[0].c,1222.7);
  assert.equal(receive(live,'10:28:00',1212),live);
});
test('rollover starts a partial candle, broker refresh restores volume without reverting price',()=>{
  const next = receive(current,'10:45:01',1225);
  assert.equal(next.bars[1].t,'2026-12-29 10:45');
  assert.equal(next.bars[1].partial,true);
  const updated = reconcileHistory(next, {source:'Upstox',bars:[...current.bars,{...next.bars[1],o:1224,c:1224,v:300,partial:false}]}, next.tickAt + 1000);
  assert.equal(updated.bars[1].v,300);
  assert.equal(updated.bars[1].c,1225);
  assert.equal(updated.bars[1].o,1224);
});
test('reject simulated, stale and out-of-session ticks and leave stored history alone',()=>{
  for (const source of ['SIM','STALE']) assert.equal(receive(current,'10:30:00',1230,source),current);
  assert.equal(receive(current,'15:30:00',1230),current);
  const stored = {...current, source:'Stored'};
  assert.equal(receive(stored,'10:30:00',1230),stored);
  const ts = '2026-12-29T10:29:00+05:30';
  assert.equal(applyQuote(current,halfHour,{price:1200,ts,source:'LIVE_UPSTOX'},Date.parse(ts)+61000),current);
});
