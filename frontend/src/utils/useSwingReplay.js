import { useEffect, useRef, useState } from 'react';
import { marketAPI, swingAPI } from '../services/api';
import { completedDate, prepare } from './swingPortfolio';
import { loadHistories, loadUniverse } from './replayCache';

const local = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
async function localRequest(resource, params) {
  const response = await fetch('/__replay/' + resource + '?' + new URLSearchParams(params), {
    credentials: 'omit',
    headers: { 'X-Local-Replay': '1' },
  });
  if (!response.ok) throw new Error('Local history unavailable');
  return response.json();
}
const remoteRequest = async (resource, params) => (await swingAPI.replay(resource, params)).data;

// Compatibility for older servers without the batch endpoint.
async function single(symbol, source) {
  if (source === 'api') {
    try {
      const { data } = await swingAPI.simulationBars(symbol);
      if (data.candles?.length) return { bars: data.candles };
    } catch {
      /* Try broker candles below. */
    }
  }
  try {
    const { data } = await marketAPI.getCandles(encodeURIComponent(symbol), { interval: 'day', days: 400 });
    if (data.source === 'UPSTOX') {
      const through = completedDate();
      return { bars: data.candles.filter((b) => String(b.t).slice(0, 10) <= through), limited: true };
    }
  } catch {
    /* Report incomplete coverage. */
  }
  return { unavailable: true };
}

function savedReplay(signals, through, loaded, capped) {
  const series = new Map(),
    sources = new Set();
  for (const [symbol, row] of loaded.results) {
    if (row.bars?.length) {
      series.set(symbol, row.bars);
      sources.add(row.limited ? 'limited' : 'api');
    }
  }
  return {
    ...prepare(signals, series, through),
    sources,
    capped,
    limited: sources.has('limited'),
    cached: loaded.cached,
    stocks: series.size,
  };
}

export function marketReplay(stocks, through, loaded) {
  const signals = [],
    series = new Map();
  let short = 0,
    unavailable = 0;
  for (const { symbol, series: segment, lot } of stocks) {
    const row = loaded.results.get(symbol);
    if (!row?.dates || row.unavailable) {
      unavailable++;
      continue;
    }
    if (row.short) short++;
    if (!row.dates.length) continue;
    series.set(symbol, row.bars);
    for (const date of row.dates) signals.push({ symbol, date, segment, lot });
  }
  signals.sort((a, b) => b.date.localeCompare(a.date) || a.symbol.localeCompare(b.symbol));
  const end = new Date(through);
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 4, 1)).toISOString().slice(0, 10);
  return {
    ...prepare(signals, series, through),
    start,
    all: true,
    stocks: stocks.length,
    matched: series.size,
    cached: loaded.cached,
    short,
    unavailable,
    sources: new Set(['api']),
    limited: false,
    capped: false,
  };
}

export function useSwingReplay(scope) {
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [input, setInput] = useState(null);
  const [status, setStatus] = useState('Loading signal history…');
  const last = useRef(null);
  const lastRetry = useRef(0);
  useEffect(() => {
    let cancelled = false,
      timer;
    async function load(retry = false) {
      setLoading(true);
      let polling = 300000;
      try {
        const through = completedDate();
        const { data } = await swingAPI.history(500);
        if (cancelled) return;
        const request = data.replayBatch ? remoteRequest : local ? localRequest : null;
        const source = data.replayBatch ? 'batch' : local ? 'local' : data.replayHistory ? 'api' : 'limited';
        const signals = data.signals
          .map((row) => ({
            symbol: row.symbol,
            date: new Date(Date.parse(row.signal_date) + 330 * 60000).toISOString().slice(0, 10),
          }))
          .filter((s) => s.date <= through);
        const signature = JSON.stringify([scope, through, source, signals]);
        const hit = last.current;
        if (!retry && hit?.signature === signature && Date.now() < hit.until) {
          setInput(hit.replay);
          setStatus('');
          return;
        }
        const options = {
          through,
          source,
          request,
          single: (s) => single(s, source),
          retry,
          cancelled: () => cancelled,
        };
        const progress =
          (title) =>
          ({ done, total, cached }) => {
            if (!cancelled && total > cached)
              setStatus(title + ' · ' + done + ' / ' + total + ' · ' + cached + ' cached');
          };
        const saved = await loadHistories({
          ...options,
          full: true,
          symbols: signals.map((s) => s.symbol),
          progress: progress('Saved stocks'),
        });
        if (cancelled) return;
        // Preserve the broker fallback for saved signals. The shorter history
        // cannot screen the full five-month window, so cache it separately.
        if (request && !saved.throttled) {
          const missing = [...saved.results.values()]
            .filter((row) => row.unavailable)
            .map((row) => row.symbol);
          if (missing.length) {
            const broker = await loadHistories({
              ...options,
              source: 'limited',
              request: null,
              symbols: missing,
              full: true,
              progress: progress('Checking Upstox history'),
            });
            if (cancelled) return;
            for (const [symbol, row] of broker.results) if (row.bars?.length) saved.results.set(symbol, row);
          }
        }
        let replay = savedReplay(signals, through, saved, data.signals.length === 500);
        if (scope === 'all' && request && !saved.throttled) {
          const preview = replay;
          setInput((previous) => (previous?.all && previous.through === through ? previous : preview));
          setStatus('Loading NSE equity list…');
          const stocks = await loadUniverse(source, request);
          if (cancelled) return;
          const market = await loadHistories({
            ...options,
            full: false,
            alreadyLoaded: saved.results,
            symbols: stocks.map((x) => x.symbol),
            progress: progress('All NSE'),
          });
          if (cancelled) return;
          if (market.throttled) {
            setStatus('History provider is busy. NSE screening paused. Retrying automatically.');
            return;
          }
          replay = marketReplay(stocks, through, market);
        }
        setInput(replay);
        if (saved.throttled) {
          setStatus('History provider is busy. Partial results shown. Retrying automatically.');
          return;
        }
        if (scope === 'all' && !request) {
          setStatus('Showing saved signals. The connected server needs the new NSE replay endpoint.');
          return;
        }
        setStatus('');
        const incomplete = replay.unavailable || replay.plans.some((p) => p.missing);
        last.current = { signature, replay, until: Date.now() + (incomplete ? 300000 : 3600000) };
        if (replay.all && !incomplete) polling = 3600000;
      } catch {
        if (!cancelled)
          setStatus(
            'Could not finish loading ' +
              (scope === 'all' ? 'NSE' : 'saved') +
              ' history. Cached batches kept. Retrying automatically.',
          );
      } finally {
        if (!cancelled) {
          setLoading(false);
          timer = setTimeout(load, polling);
        }
      }
    }
    load(revision !== lastRetry.current);
    lastRetry.current = revision;
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [scope, revision]);
  return {
    input: scope === 'saved' && input?.all ? null : input,
    loading,
    status,
    retry: () => setRevision((n) => n + 1),
  };
}
