import { chartBars } from './chartFrames.mjs';

export async function loadHistory(marketAPI, symbol, { label, interval, days, minutes, range }) {
  const params = { chart: true, interval, days, range, includeToday: interval === '1minute' };
  const response = await marketAPI.getCandles(symbol, params).catch(() => null);
  const bars = chartBars(response?.data?.candles || [], minutes, interval);
  if (bars.length) return { bars, source: response.data.source === 'STORED' ? 'Stored' : 'Upstox' };

  if (minutes) {
    const reason = response?.data?.error || 'No intraday data returned.';
    return { bars: [], error: `${label ?? minutes + 'm'} unavailable. ${reason} Retry or select 1D for daily history.` };
  }

  const storedResponse = await marketAPI.getStoredPrices(symbol, range === 'all' ? 2000 : interval === 'week' ? 600 : 100).catch(() => null);
  const stored = (storedResponse?.data?.data || []).map(row => ({
    o: +row.open, h: +row.high, l: +row.low, c: +row.close, v: +row.volume,
    t: String(row.date).slice(0, 10),
  }));
  return { bars: chartBars(stored, undefined, interval), source: 'Stored',
    error: response?.data?.error || (response ? 'No price history returned for this symbol.' : 'Price history request failed.') };
}

// Quote samples have a price but no per-candle volume. Keep the last reported
// volume until the broker supplies the next OHLCV snapshot.
export function applyQuote(history, frame, quote, now) {
  const stamp = Date.parse(quote.ts);
  const price = quote.price;
  if (history.source !== 'Upstox' || !history.bars.length ||
      !/^(LIVE_)?UPSTOX(_REST)?$/.test(quote.source) ||
      !Number.isFinite(price) || price <= 0 || !Number.isFinite(stamp) ||
      now - stamp > 60000 || stamp > now + 5000 || stamp <= (history.tickAt ?? 0)) return history;

  const local = new Date(stamp + 330 * 60000);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  if ([0,6].includes(local.getUTCDay()) || minutes < 555 || minutes >= 930) return history;

  const [sample] = chartBars([{ t: quote.ts, o: price, h: price, l: price, c: price }],
    frame.minutes, frame.interval);
  const last = history.bars.at(-1);
  if (!sample || sample.t < last.t) return history;
  const bars = history.bars.slice();
  if (sample.t === last.t) {
    bars[bars.length - 1] = { ...last, h: Math.max(last.h, price), l: Math.min(last.l, price), c: price };
  } else {
    bars.push({ ...sample, partial: true });
    if (frame.interval !== 'month' && bars.length > 100) bars.shift();
  }
  return { ...history, bars, tickAt: stamp };
}

export function reconcileHistory(previous, snapshot, now = Date.now()) {
  if (!previous?.bars.length) return snapshot;
  if (!snapshot.bars.length || (previous.source === 'Upstox' && snapshot.source !== 'Upstox')) return previous;
  if (!previous.tickAt) return snapshot;
  const last = previous.bars.at(-1);
  const latest = snapshot.bars.at(-1);
  if (latest.t > last.t || (latest.t === last.t && now - previous.tickAt > 60000)) return snapshot;
  const bars = snapshot.bars.slice();
  if (latest.t === last.t) {
    bars[bars.length - 1] = { ...latest, h: Math.max(latest.h, last.h), l: Math.min(latest.l, last.l), c: last.c };
  } else {
    bars.push(...previous.bars.filter(bar => bar.t > latest.t));
  }
  return { ...snapshot, bars, tickAt: previous.tickAt };
}
