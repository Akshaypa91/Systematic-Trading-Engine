'use strict';

// ── Math (oldest→newest arrays) ───────────────────────────────────────────────
const last = (a) => a[a.length - 1];

function sma(values, len, offset = 0) {
  const end = values.length - offset;
  if (end < len) return null;
  let s = 0;
  for (let i = end - len; i < end; i++) s += values[i];
  return s / len;
}

function atr14(candles, len = 14) {
  if (candles.length < len + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
  }
  let a = sma(trs.slice(0, len), len);
  for (let i = len; i < trs.length; i++) a = (a * (len - 1) + trs[i]) / len;
  return a;
}

function highest(values, len, offset = 0) {
  const end = values.length - offset;
  const start = Math.max(0, end - len);
  if (end <= start) return null;
  let m = -Infinity;
  for (let i = start; i < end; i++) if (values[i] > m) m = values[i];
  return m;
}

function lowest(values, len, offset = 0) {
  const end = values.length - offset;
  const start = Math.max(0, end - len);
  if (end <= start) return null;
  let m = Infinity;
  for (let i = start; i < end; i++) if (values[i] < m) m = values[i];
  return m;
}

// ── Strategy — every rule must pass (strict) ──────────────────────────────────
function evaluateSwing(candles) {
  if (!Array.isArray(candles) || candles.length < 210) return { ok: false };

  const closes = candles.map(c => c.c);
  const highs = candles.map(c => c.h);
  const lows = candles.map(c => c.l);
  const vols = candles.map(c => c.v ?? 0);

  const close = last(closes);
  const prevClose = closes[closes.length - 2];
  const low = last(lows);
  const volume = last(vols);

  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const sma50p5 = sma(closes, 50, 5);
  const sma200p5 = sma(closes, 200, 5);
  const volSma50 = sma(vols, 50);
  const atr = atr14(candles);
  const lookback = Math.min(252, candles.length - 1);
  const high52Prev = highest(highs, lookback, 1);
  const atrPct = atr != null ? atr / close : null;

  const breakout =
    close > 50 &&
    close > sma200 && close > sma50 && sma50 > sma200 &&
    sma50 > sma50p5 && sma200 > sma200p5 &&
    close >= high52Prev && prevClose < high52Prev &&
    volSma50 != null && volume > volSma50 * 2 &&
    close > prevClose * 1.005 &&
    volume * close > 20000000 &&
    atrPct != null && atrPct >= 0.015 && atrPct <= 0.05;

  if (!breakout) return { ok: true, breakout: false };

  const entry = close * 1.001;
  const sl = Math.max(low, lowest(lows, 5)) * 0.995;
  const slDist = entry - sl;

  return {
    ok: true,
    breakout: true,
    signalDate: String(last(candles).t).slice(0, 10),
    close,
    entry: Number(entry.toFixed(2)),
    sl: Number(sl.toFixed(2)),
    slPct: Number(((slDist / entry) * 100).toFixed(2)),
    t1: Number((entry + 1.5 * atr).toFixed(2)),
    t2: Number((entry + 3.0 * atr).toFixed(2)),
    rr1: Number((slDist > 0 ? (entry + 1.5 * atr - entry) / slDist : 0).toFixed(2)),
    rr2: Number((slDist > 0 ? (entry + 3.0 * atr - entry) / slDist : 0).toFixed(2)),
  };
}

module.exports = { evaluateSwing };
