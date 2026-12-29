import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { readChartFrame, saveChartFrame } from '../utils/chartFrames.mjs';
import useLivePrice from './useLivePrice';
import { applyQuote, reconcileHistory, loadHistory } from '../utils/chartHistory.mjs';
import { marketAPI } from '../services/api';
import { useTradingMode } from '../context/TradingModeContext';

export default function useChartHistory(symbol, initial) {
  const { user } = useAuth();
  const account = user?.id ?? user?.email ?? 'local';
  const [frame, setFrame] = useState(() => readChartFrame(account, initial));
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const { brokerLinked } = useTradingMode();
  const { price, ts, source, wsStatus } = useLivePrice(symbol);
  useEffect(() => {
    let current = true;
    let pending = false;
    const key = { symbol, frame, refresh, brokerLinked };
    async function fetchHistory(background) {
      if (pending || (background && document.hidden)) return;
      pending = true;
      const history = await loadHistory(marketAPI, symbol, frame)
        .catch(() => ({ bars: [], error: 'Unable to read price history.' }));
      pending = false;
      if (!current) return;
      const fetchedAt = Date.now();
      setResult(prev => ({ ...key, ...(background ? reconcileHistory(prev, history, fetchedAt) : history), fetchedAt }));
    }
    fetchHistory(false);
    const sync = () => fetchHistory(true);
    const timer = window.setInterval(sync, 60000);
    document.addEventListener('visibilitychange', sync);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [symbol, frame, refresh, brokerLinked]);

  const loading = !result || result.symbol !== symbol || result.frame !== frame ||
    result.refresh !== refresh || result.brokerLinked !== brokerLinked;
  const ready = !loading && result.source === 'Upstox';
  useEffect(() => {
    if (!ready || wsStatus !== 'connected') return;
    const now = Date.now();
    setResult(prev => applyQuote(prev, frame, { price, ts, source }, now));
  }, [ready, price, ts, source, frame, wsStatus]);

  const bars = loading ? [] : result.bars;
  const visible = frame.label;
  let status = 'Loading price history…';
  if (!loading) {
    status = bars.length
      ? `${result.source} · ${visible === 'All' ? 'Monthly' : visible} candles · ${bars[0].t} – ${bars.at(-1).t} IST`
      : result.error;
  }

  if (ready && result.tickAt) {
    const time = new Date(result.tickAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' });
    const stale = result.fetchedAt - result.tickAt > 60000 || wsStatus !== 'connected';
    status += ` · Last quote ${time} IST · ${stale ? 'Quote updates paused' : 'Candle in progress'}`;
    if (bars.some(bar => bar.partial)) status += ' · Partial candles from quotes · Volume pending';
  }
  if (!loading && wsStatus !== 'connected') status += ' · Quote feed offline';

  const retry = () => setRefresh(n => n + 1);
  function select(next) {
    saveChartFrame(account, next);
    if (next !== frame) setFrame(next);
    else if (!loading && !bars.length) retry();
  }
  return { bars, loading, status, visible, select, retry, quote: { price, source, wsStatus, ts } };
}
