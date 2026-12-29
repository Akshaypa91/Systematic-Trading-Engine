export const frames = [
  { label: '1m', minutes: 1, interval: '1minute', days: 7 },
  { label: '5m', minutes: 5, interval: '1minute', days: 7 },
  { label: '15m', minutes: 15, interval: '1minute', days: 14 },
  { label: '30m', minutes: 30, interval: '30minute', days: 20 },
  { label: '1h', minutes: 60, interval: '30minute', days: 30 },
  { label: '1D', interval: 'day', days: 180 },
  { label: '1W', interval: 'week', days: 730, title: 'Weekly candles' },
  { label: 'All', interval: 'month', range: 'all', title: 'All available history · monthly candles' },
];

export function readChartFrame(account, initial) {
  const fallback = frames.find(frame => frame.label === initial);
  try {
    const saved = window.localStorage.getItem(`systra.chart.frame.${account}`);
    return frames.find(frame => frame.label === saved) ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveChartFrame(account, frame) {
  try {
    window.localStorage.setItem(`systra.chart.frame.${account}`, frame.label);
  } catch {
    // Storage may be blocked. The active chart still keeps its selection.
  }
}

// Bucket from the NSE open in IST. Never join the short closing bar to the next day.
export function chartBars(rows, minutes, interval) {
  const unique = new Map();
  for (const row of rows) {
    const stamp = Date.parse(row.t);
    if (!Number.isFinite(stamp) || ![row.o,row.h,row.l,row.c].every(n => Number.isFinite(n) && n > 0)) continue;
    unique.set(stamp, row);
  }
  const buckets = new Map();
  for (const stamp of [...unique.keys()].sort((a,b) => a-b)) {
    const row = unique.get(stamp);
    const local = new Date(stamp + 330 * 60000);
    if (interval === 'week') {
      local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
    }
    const day = local.toISOString().slice(0,10);
    const offset = local.getUTCHours() * 60 + local.getUTCMinutes() - 555;
    if (minutes && (offset < 0 || offset >= 375)) continue;
    const start = 555 + Math.floor(offset / (minutes || 1)) * (minutes || 1);
    const clock = String(Math.floor(start / 60)).padStart(2,'0') + ':' + String(start % 60).padStart(2,'0');
    const t = interval === 'month' ? day.slice(0, 7) : minutes ? day + ' ' + clock : day;
    const bar = buckets.get(t);
    const volume = Number(row.v) || 0;
    if (!bar) {
      buckets.set(t, { ...row, v: volume, t, label: interval === 'month' || interval === 'week' ? t : t.slice(5).replace('-', '/') });
    } else {
      bar.h = Math.max(bar.h, row.h);
      bar.l = Math.min(bar.l, row.l);
      bar.c = row.c;
      bar.v += volume;
    }
  }
  const bars = [...buckets.values()];
  return interval === 'month' ? bars : bars.slice(-100);
}
