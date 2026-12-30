// Offline regression checks for the Swing Performance report and background job.
'use strict';
const assert = require('node:assert/strict');
const db = require('../src/config/database');
const scanner = require('../src/services/swingScanService');
const axios = require('axios');
const { scoreHistory, summarise, autoScore, evaluatePending, getPerformance } = require('../src/services/swingOutcomes');

const signal = { entry: 100, sl: 90, t1: 120, signal_date: '2025-01-02', symbol: 'ABC' };
const rows = Array.from({ length: 140 }, (_, i) => {
  if (i < 20) return { ...signal, outcome: 'EXPIRED', r_multiple: '0.974' };
  if (i < 28) return { ...signal, outcome: 'STOPPED', r_multiple: '-1' };
  return { ...signal, outcome: i < 30 ? 'OPEN' : null, t1: 160 };
});
const { overall: o } = summarise(rows);
assert.deepEqual([o.signals, o.decided, o.open, o.unscored], [140, 28, 2, 110]);
assert.deepEqual([o.winRatePct, o.avgR, o.totalR, o.avgRR, o.breakevenWinRatePct],
  [71.4, 0.41, 11.48, 0.97, 50.7]);
assert.equal(summarise(rows.slice(28)).overall.breakevenWinRatePct, null);
const mixed = summarise([
  { ...signal, outcome: 'EXPIRED', r_multiple: 0 },
  { ...signal, outcome: 'TARGET', r_multiple: null },
  { ...signal, outcome: 'EXPIRED', r_multiple: 0.004 },
  { ...signal, signal_date: '2025-02-03', outcome: 'EXPIRED', r_multiple: 0.004 },
]).overall;
assert.deepEqual([mixed.flat, mixed.losses, mixed.unscored, mixed.totalR, mixed.avgR], [1, 0, 1, 0.008, 0.003]);

const bars = [
  { date: signal.signal_date, low: 80, high: 130, close: 100 },
  { date: '2025-01-03', low: 99, high: 125, close: 120 },
];
const beforeClose = new Date('2025-01-03T09:59:00Z');
assert.equal(scoreHistory(signal, bars, beforeClose).outcome, 'OPEN');
assert.equal(scoreHistory(signal, bars, new Date('2025-01-03T10:00:00Z')).outcome, 'TARGET');
assert.throws(() => scoreHistory(signal, []), /Missing/);
assert.throws(() => scoreHistory(signal, bars.slice(0, 1), new Date('2025-02-01')), /Incomplete/);
assert.throws(() => scoreHistory(signal, [bars[0], { ...bars[1], low: null }]), /Invalid/);

async function checkJob() {
  require('../src/config/logger').warn = () => {};
  let requests = 0;
  const updates = [];
  scanner.ensureTable = async () => {};
  scanner.getHistorySource = async () => ({ keys: new Map() });
  const records = [{ ...signal, id: 1 }, { ...signal, id: 2, t1: 160 },
    { ...signal, id: 3, outcome: 'OPEN', evaluated_ms: Date.now() },
    { ...signal, id: 4, outcome: 'STOPPED', r_multiple: -1 }];
  db.query = async (sql, params) => {
    if (sql.includes('UPDATE')) {
      updates.push(params);
      Object.assign(records.find(row => row.id === params[5]), { outcome: params[0], r_multiple: params[3] });
    }
    return [records];
  };
  axios.get = async () => {
    requests++;
    return { data: { chart: { result: [{
      timestamp: bars.map(b => Date.parse(b.date) / 1000),
      indicators: { quote: [{ low: [80, 99], high: [130, 125], close: [100, 120] }] },
    }] } } };
  };
  const initial = await getPerformance();
  assert.equal(initial.autoScore, true);
  assert.equal(initial.scoring.running, true);
  const result = await evaluatePending();
  assert.equal(requests, 1);
  assert.deepEqual(updates, [['TARGET', 120, '2025-01-03', 2, 1, 1]]);
  assert.deepEqual(result, { running: false, total: 2, checked: 1, resolved: 1, failed: 1 });
  assert.deepEqual((await getPerformance()).scoring, result);
  assert.equal(await autoScore(), null);
  assert.equal(requests, 1);
  records[2].evaluated_ms = Date.now() - 7 * 86400000;
  const next = await autoScore();
  assert.equal(next.total, 1);
  assert.equal(next.resolved, 1);
  assert.equal(updates[1][5], 3);
}
checkJob().then(() => console.log('Swing performance regression checks passed')).catch(err => { console.error(err); process.exitCode = 1; });
