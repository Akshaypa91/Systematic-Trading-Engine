// src/services/swingOutcomes.js
// ─────────────────────────────────────────────────────────────────────────────
// Did the swing signals actually work?
//
// Every signal in swing_signals carries entry / SL / T1 / T2. This module walks
// the REAL daily bars that came after each signal and records what happened, so
// the scanner can be scored instead of admired.
//
// Two decisions here matter more than the code:
//
// 1. SAME-BAR AMBIGUITY. A daily bar has a high and a low but no ordering. When
//    one bar's high >= T1 and its low <= SL, we cannot know which came first,
//    and assuming the target is exactly how backtests manufacture edges that
//    vanish live. We always assume the STOP hit first. Pessimistic, and honest.
//
// 2. WIN RATE ALONE IS MEANINGLESS. These signals have R:R below 1 (a ₹100 risk
//    chasing ₹61–78 of reward), so a 60% win rate can still lose money. Every
//    outcome therefore stores an R-MULTIPLE, and the aggregate reports
//    expectancy in R alongside the breakeven win rate implied by the actual
//    reward:risk. Win rate without those two numbers is decoration.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const axios  = require('axios');
const db     = require('../config/database');
const logger = require('../config/logger');

// How long a breakout gets to work before it is called a failure.
//
// One trading week. A fresh-breakout setup is a momentum bet: if the move has
// not started within days, the reason for the entry has gone, and holding on
// past that is a different trade from the one the scanner signalled. A longer
// horizon flatters the strategy by letting stale positions wander into their
// targets weeks later — returns you could not have captured by following the
// rules as written.
const HORIZON_BARS = Math.max(1, parseInt(process.env.SWING_HORIZON_BARS || '5', 10) || 5);

// ── Outcome resolution (pure — no I/O, fully unit-testable) ──────────────────

/**
 * Walk bars after entry and classify the trade.
 *
 * @param {{entry:number, sl:number, t1:number}} sig
 * @param {Array<{date:string, high:number, low:number, close:number}>} bars
 *        Daily bars STRICTLY AFTER the signal date, chronological.
 * @param {number} [horizon=HORIZON_BARS]
 * @returns {{outcome:'TARGET'|'STOPPED'|'EXPIRED'|'OPEN', exitPrice:number|null,
 *            exitDate:string|null, rMultiple:number|null, barsHeld:number}}
 */
function resolveOutcome(sig, bars, horizon = HORIZON_BARS) {
  const entry = Number(sig.entry);
  const sl    = Number(sig.sl);
  const t1    = Number(sig.t1);
  const risk  = entry - sl;

  // A non-positive risk means a malformed signal (stop at or above entry).
  // R-multiples would be meaningless, so refuse rather than emit a number.
  if (!(sl > 0 && risk > 0 && t1 > entry && Number.isFinite(t1))) {
    return { outcome: 'OPEN', exitPrice: null, exitDate: null, rMultiple: null, barsHeld: 0 };
  }

  const window = bars.slice(0, horizon);

  for (let i = 0; i < window.length; i++) {
    const b = window[i];
    const hitTarget = Number(b.high) >= t1;
    const hitStop   = Number(b.low)  <= sl;

    // Both in one bar → assume the stop. See note 1 at the top of this file.
    if (hitStop) {
      return { outcome: 'STOPPED', exitPrice: sl, exitDate: b.date, rMultiple: -1, barsHeld: i + 1 };
    }
    if (hitTarget) {
      return {
        outcome: 'TARGET', exitPrice: t1, exitDate: b.date,
        rMultiple: +((t1 - entry) / risk).toFixed(3), barsHeld: i + 1,
      };
    }
  }

  // Ran out of horizon → mark to the last close. This is a real result, not a
  // "still working" trade, and it usually sits between 0 and -1R.
  if (window.length >= horizon) {
    const last = window[window.length - 1];
    return {
      outcome: 'EXPIRED', exitPrice: Number(last.close), exitDate: last.date,
      rMultiple: +((Number(last.close) - entry) / risk).toFixed(3), barsHeld: window.length,
    };
  }

  // Not enough bars have printed yet — genuinely undecided. Must be excluded
  // from win rate rather than quietly counted as a loss.
  return { outcome: 'OPEN', exitPrice: null, exitDate: null, rMultiple: null, barsHeld: window.length };
}

/**
 * Aggregate resolved outcomes into monthly and overall performance.
 * Open trades are counted and reported, but never scored.
 */
/**
 * YYYY-MM from a value that may be a JS Date or a string.
 *
 * mysql2 hydrates DATE columns into Date objects, so String(row.signal_date)
 * gives "Thu Jul 30 2026 …" and slicing 7 chars off that yields "Thu Jul" —
 * which reached the UI as "Invalid Date". Normalise explicitly instead of
 * assuming the driver hands back an ISO string.
 */
function _monthOf(v) {
  if (v instanceof Date && !isNaN(v)) {
    // Local parts, not toISOString(): a date-only value at IST midnight shifts
    // to the previous day in UTC, which would misfile month boundaries.
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}`;
  }
  const s = String(v ?? '');
  const m = s.match(/^(\d{4})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}`;
  const d = new Date(s);
  return isNaN(d) ? 'unknown' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** YYYY-MM-DD from a Date or string — same driver caveat as _monthOf. */
function _dayOf(v) {
  if (v instanceof Date && !isNaN(v)) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v ?? '').slice(0, 10);
}

function summarise(rows) {
  const byMonth = new Map();

  const blank = month => ({
    month, signals: 0, open: 0, unscored: 0, decided: 0,
    wins: 0, losses: 0, flat: 0, expired: 0, gains: 0, lossesR: 0,
  });
  const overall = blank();
  for (const row of rows) {
    const month = _monthOf(row.signal_date);
    if (!byMonth.has(month)) byMonth.set(month, blank(month));
    const r = Number(row.r_multiple);
    for (const m of [overall, byMonth.get(month)]) {
      m.signals++;
      if (row.outcome === 'OPEN') { m.open++; continue; }
      if (!['TARGET', 'STOPPED', 'EXPIRED'].includes(row.outcome) ||
          row.r_multiple == null || row.r_multiple === '' || !Number.isFinite(r)) {
        m.unscored++;
        continue;
      }
      m.decided++;
      if (row.outcome === 'EXPIRED') m.expired++;
      if (r > 0) { m.wins++; m.gains += r; }
      else if (r < 0) { m.losses++; m.lossesR -= r; }
      else m.flat++;
    }
  }

  function finish({ gains, lossesR, ...m }) {
    const total = gains - lossesR;
    const payoff = m.wins && m.losses ? (gains / m.wins) / (lossesR / m.losses) : null;
    // Flat exits contribute zero R and remain in the win-rate denominator.
    return {
      ...m, totalR: +total.toFixed(3),
      winRatePct: m.decided ? +(100 * m.wins / m.decided).toFixed(1) : null,
      avgR: m.decided ? +(total / m.decided).toFixed(3) : null,
      avgRR: payoff == null ? null : +payoff.toFixed(2),
      breakevenWinRatePct: payoff == null ? null
        : +(100 * (m.wins + m.losses) / m.decided / (1 + payoff)).toFixed(1),
    };
  }
  const months = [...byMonth.values()].map(finish).sort((a, b) => b.month.localeCompare(a.month));
  const all = finish(overall);

  // Sample-size honesty. Below ~30 decided trades a win rate is noise, and
  // saying so is more useful than printing it with a decimal point.
  all.reliable = all.decided >= 30;
  all.verdict = all.signals === 0
    ? 'No signals recorded yet — nothing to score.'
    : all.decided === 0
    ? (all.unscored > 0
        ? `${all.unscored} signal${all.unscored === 1 ? '' : 's'} awaiting automatic scoring against daily prices.`
        : `${all.open} signal${all.open === 1 ? '' : 's'} still within the ${HORIZON_BARS}-session window — no outcome to report yet.`)
    : !all.reliable
      ? `Only ${all.decided} resolved trades — too few to conclude anything. Treat this as a sanity check, not a result.`
      : `Average result across ${all.decided} resolved signals is ${all.avgR}R.`;

  return { months, overall: all, horizonBars: HORIZON_BARS };
}

// ── Price source ─────────────────────────────────────────────────────────────
// Yahoo daily bars: no broker session required, so performance can be scored
// even when Upstox is disconnected. Swing signals are daily-resolution anyway.

async function fetchDailyBars(symbol, start) {
  const to = Math.floor(Date.now() / 1000);
  const from = Date.parse(start) / 1000 - 86400;
  const res  = await axios.get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS`, {
    params:  { period1: from, period2: to, interval: '1d', events: 'history' },
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    timeout: 15000,
  });
  const r = res.data?.chart?.result?.[0];
  const ts = r?.timestamp || [];
  const q  = r?.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i];
    if (c == null) continue;                       // Yahoo pads holidays with nulls
    bars.push({
      date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
      high: Number(q.high?.[i]), low: Number(q.low?.[i]), close: Number(c),
    });
  }

  return bars;
}

// ── Persistence ──────────────────────────────────────────────────────────────

let _migrated = false;
async function ensureColumns() {
  if (_migrated) return;
  await require('./swingScanService').ensureTable();
  const alters = [
    `ALTER TABLE swing_signals ADD COLUMN IF NOT EXISTS outcome VARCHAR(10)`,
    `ALTER TABLE swing_signals ADD COLUMN IF NOT EXISTS exit_price DECIMAL(14,2)`,
    `ALTER TABLE swing_signals ADD COLUMN IF NOT EXISTS exit_date DATE`,
    `ALTER TABLE swing_signals ADD COLUMN IF NOT EXISTS r_multiple DECIMAL(8,3)`,
    `ALTER TABLE swing_signals ADD COLUMN IF NOT EXISTS bars_held INT`,
    `ALTER TABLE swing_signals ADD COLUMN IF NOT EXISTS evaluated_at TIMESTAMP NULL`,
  ];
  for (const sql of alters) {
    await db.query(sql);
  }
  _migrated = true;
}

// Use the same daily candles as the scanner when a broker session is available.
async function history(symbol, day, broker) {
  const key = broker.keys.get(symbol);
  if (key && day >= new Date(Date.now() - 399 * 86400000).toISOString().slice(0, 10)) {
    try {
      const candles = await require('./swingScanService').fetchDailyCandles(key, broker.token);
      const bars = candles.map(c => ({ date: _dayOf(c.t), high: c.h, low: c.l, close: c.c }));
      if (bars.some(b => b.date === day)) return bars;
    } catch { logger.debug(`[SwingOutcomes] Falling back to Yahoo for ${symbol}`); }
  }
  return fetchDailyBars(symbol, day);
}

function scoreHistory(row, bars, now = new Date()) {
  const day = _dayOf(row.signal_date);
  const ist = new Date(now.getTime() + 330 * 60000).toISOString();
  const today = ist.slice(0, 10);
  if (!(Number(row.sl) > 0 && Number(row.entry) > Number(row.sl) &&
        Number(row.t1) > Number(row.entry) && Number.isFinite(Number(row.t1)))) {
    throw new Error('Invalid signal levels');
  }
  if (!bars.some(b => b.date === day)) throw new Error('Missing signal date');
  const after = bars.filter(b => b.date > day &&
    (b.date < today || (b.date === today && ist.slice(11, 16) >= '15:30')));
  for (const [i, bar] of after.slice(0, HORIZON_BARS).entries()) {
    if (![bar.high, bar.low, bar.close].every(Number.isFinite) ||
        !(bar.low > 0 && bar.low <= bar.close && bar.close <= bar.high) ||
        (i && bar.date <= after[i - 1].date)) throw new Error('Invalid daily history');
  }
  const result = resolveOutcome(row, after);
  if (result.outcome === 'OPEN' && ((row.outcome && row.outcome !== 'OPEN' && row.r_multiple != null) ||
      Date.parse(today) - Date.parse(after.at(-1)?.date || day) > 7 * 86400000)) {
    throw new Error('Incomplete history');
  }
  return result;
}

let active = null;
let progress = null;
const retries = new Map();
const RETRY_MS = 30 * 60000;

async function readSignals() {
  await ensureColumns();
  const [rows] = await db.query(
    `SELECT id, signal_date, symbol, entry, sl, t1, outcome, r_multiple, exit_date,
            UNIX_TIMESTAMP(evaluated_at) * 1000 AS evaluated_ms
       FROM swing_signals ORDER BY signal_date DESC, id DESC LIMIT 1000`
  );
  return rows;
}

// 15:30 IST is 10:00 UTC. Give the data provider five minutes to publish.
function lastClose(now) {
  const date = new Date(now);
  date.setUTCHours(10, 5, 0, 0);
  if (+date > now) date.setUTCDate(date.getUTCDate() - 1);
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() - 1);
  return +date;
}

function due(row, now) {
  if (['TARGET', 'STOPPED', 'EXPIRED'].includes(row.outcome) && row.r_multiple != null) return false;
  if (retries.get(row.id) > now) return false;
  return row.outcome !== 'OPEN' || !(Number(row.evaluated_ms) >= lastClose(now));
}

async function autoScore(rows) {
  if (active) return active;
  const signals = rows || await readSignals();
  const now = Date.now();
  for (const [id, until] of retries) if (until <= now) retries.delete(id);
  const pending = signals.filter(row => due(row, now));
  if (pending.length) return evaluatePending({ rows: pending });
  return null;
}

async function runScoring({ limit = 1000, force = false, rows }, job) {
  rows = rows || await readSignals();
  const groups = new Map();
  for (const row of rows) {
    if (!force && ['TARGET', 'STOPPED', 'EXPIRED'].includes(row.outcome) && row.r_multiple != null) continue;
    if (!groups.has(row.symbol)) groups.set(row.symbol, []);
    groups.get(row.symbol).push(row);
    if (++job.total >= limit) break;
  }
  if (!job.total) return job;
  const broker = await require('./swingScanService').getHistorySource();
  const queue = groups.entries();
  let nextRequest = 0;
  async function worker() {
    for (const [symbol, signals] of queue) {
      const start = Math.max(Date.now(), nextRequest);
      nextRequest = start + 250;
      await new Promise(resolve => setTimeout(resolve, start - Date.now()));
      let bars;
      try {
        bars = await history(symbol, _dayOf(signals.at(-1).signal_date), broker);
      } catch (err) {
        job.failed += signals.length;
        for (const row of signals) retries.set(row.id, Date.now() + RETRY_MS);
        logger.warn(`[SwingOutcomes] ${symbol} history unavailable (${err.response?.status || err.code || 'unknown'})`);
        continue;
      }
      for (const row of signals) {
        try {
          const out = scoreHistory(row, bars);
          await db.query(
            `UPDATE swing_signals SET outcome = ?, exit_price = ?, exit_date = ?,
                r_multiple = ?, bars_held = ?, evaluated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [out.outcome, out.exitPrice, out.exitDate, out.rMultiple, out.barsHeld, row.id]
          );
          retries.delete(row.id);
          job.checked++;
          if (out.outcome !== 'OPEN') job.resolved++;
        } catch (err) {
          retries.set(row.id, Date.now() + RETRY_MS);
          job.failed++;
          logger.warn(`[SwingOutcomes] ${symbol} ${err.message}`);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return job;
}

function evaluatePending(options = {}) {
  if (active) return active;
  progress = { running: true, total: 0, checked: 0, resolved: 0, failed: 0 };
  active = runScoring(options, progress).catch(err => {
    progress.error = 'Scoring stopped. Check the database connection and retry.';
    throw err;
  }).finally(() => {
    progress.running = false;
    active = null;
  });
  return active;
}

function startScoring() {
  evaluatePending({ force: true }).catch(err => logger.error(`[SwingOutcomes] ${err.message}`));
  return progress;
}

/** Monthly + overall performance over the recorded signals. */
async function getPerformance() {
  const snapshot = progress && { ...progress };
  const rows = await readSignals();
  // Keep polling if a job finished while this snapshot was being read.
  if (!snapshot?.running && !active) {
    autoScore(rows).catch(err => logger.error(`[SwingOutcomes] ${err.message}`));
  }
  return { ...summarise(rows), scoring: snapshot?.running ? snapshot : progress && { ...progress }, autoScore: true };
}

module.exports = { autoScore, startScoring, scoreHistory, resolveOutcome, summarise, evaluatePending, getPerformance, HORIZON_BARS };
