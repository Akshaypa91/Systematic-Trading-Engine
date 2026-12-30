'use strict';

const { replayBars } = require('./swingHistory');
const { evaluateSwing } = require('./swingRules');

// Bound work across simultaneous browser sessions. replayBars also coalesces
// identical in-flight requests with the single-symbol history endpoint.
const slots = 6;
let active = 0,
  resumeAt = 0;
const waiting = [];
const screened = new Map();
// Each cutoff is shared by every stock traded on this session.
const cutoffs = new Map();
let period;

function windowFor(now) {
  const ist = new Date(now + 330 * 60000);
  const year = ist.getUTCFullYear(),
    month = ist.getUTCMonth();
  const day = (m, d) => new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
  return { from: day(month - 5, 1), through: day(month, 0) };
}

function screen(symbol, candles, { from, through }) {
  const dates = [];
  const bars = candles.filter(
    (b) =>
      b.t <= through &&
      b.l > 0 &&
      b.v >= 0 &&
      [b.o, b.h, b.l, b.c, b.v].every(Number.isFinite) &&
      b.h >= Math.max(b.o, b.c) &&
      b.l <= Math.min(b.o, b.c),
  );
  if (!bars.length || bars.at(-1).t < from) return { symbol, unavailable: true };
  let first = 0,
    eligible = false;
  for (let i = 209; i < bars.length; i++) {
    const b = bars[i];
    if (b.t < from) continue;
    if (!cutoffs.has(b.t)) {
      cutoffs.set(b.t, new Date(Date.parse(b.t) - 400 * 86400000).toISOString().slice(0, 10));
    }
    const cutoff = cutoffs.get(b.t);
    while (bars[first].t < cutoff) first++;
    if (i - first < 209) continue;
    eligible = true;
    // Cheap necessary conditions, then exactly the live scanner's rules.
    if (b.c <= 50 || b.c * b.v <= 20000000 || b.c <= bars[i - 1].c * 1.005) continue;
    // Most sessions fail the prior-high test. Stop on the first higher
    // candle before allocating arrays and calculating ATR and moving averages.
    let j = i - 1;
    const start = Math.max(first, i - 252);
    while (j >= start && bars[j].h <= b.c) j--;
    if (j >= start) continue;
    if (evaluateSwing(bars.slice(first, i + 1)).breakout) dates.push(b.t);
  }
  return { symbol, dates, short: !eligible };
}

async function one(symbol, full, now, window) {
  if (!full && screened.has(symbol)) return screened.get(symbol);
  if (active >= slots) await new Promise((resolve) => waiting.push(resolve));
  else active++;
  try {
    if (Date.now() < resumeAt) return { symbol, throttled: true };
    const { candles } = await replayBars(symbol, now);
    const summary = screen(symbol, candles, window);
    // A delisted stock may still have usable prices for older saved signals.
    if (summary.unavailable) return full && candles.length ? { symbol, bars: candles } : summary;
    // Symbols without any setups need only a few bytes on repeat requests.
    // Keep the same 400-day lookback as the scanner for the earliest setup.
    const cutoff = summary.dates.length
      ? new Date(Date.parse(summary.dates[0]) - 400 * 86400000).toISOString().slice(0, 10)
      : null;
    const result = { ...summary, windowed: true, bars: cutoff ? candles.filter((b) => b.t >= cutoff) : [] };
    if (period === window.through && screened.size < 5000) screened.set(symbol, result);
    return full ? { ...summary, bars: candles } : result;
  } catch (err) {
    if (err.response?.status === 429) {
      resumeAt = Date.now() + Math.max(60, Number(err.response.headers?.['retry-after']) || 0) * 1000;
      return { symbol, throttled: true };
    }
    return { symbol, unavailable: true };
  } finally {
    if (waiting.length) waiting.shift()();
    else active--;
  }
}

async function replayBatch(query, now = Date.now()) {
  const symbols = [...new Set(String(query.symbols || '').split(','))];
  if (symbols.length > 24 || symbols.some((s) => !/^[A-Z0-9&._-]{1,40}$/.test(s)))
    throw new RangeError('Invalid symbol batch');
  const window = windowFor(now);
  if (period !== window.through) {
    period = window.through;
    screened.clear();
    cutoffs.clear();
  }
  const records = await Promise.all(symbols.map((s) => one(s, query.full === '1', now, window)));
  return { ...window, records };
}
module.exports = { replayBatch, screen, windowFor };
