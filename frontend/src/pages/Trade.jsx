// src/pages/Trade.jsx — fully responsive
import { useState, useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import DeskHeader from '../components/DeskHeader';
import MarketWatch from '../components/MarketWatch';
import { WatchChart } from '../components/MarketChart';
import { useAuth } from '../context/AuthContext';
import AppShell     from '../components/AppShell';
import Toast        from '../components/Toast';
import SearchBar    from '../components/SearchBar';
import StockCard    from '../components/StockCard';
import TradePanel   from '../components/TradePanel';
import PortfolioCard from '../components/PortfolioCard';
import CapitalSetup from '../components/CapitalSetup';
import PriceChart from '../components/PriceChart';
import { marketAPI, manualTradeAPI, signalAPI, simAPI, liveAPI } from '../services/api';
import { Info, Layers, Loader2 } from 'lucide-react';
import LiveOrderModal, { REJECTION_HELP } from '../components/LiveOrderModal';
import LiveOrderPanel    from '../components/LiveOrderPanel';
import RealMoneyArmModal from '../components/RealMoneyArmModal';
import BrokerStatusCard  from '../components/BrokerStatusCard';
import LiveModeBanner    from '../components/LiveModeBanner';
import { useTradingMode } from '../context/TradingModeContext';
import useLivePrice      from '../hooks/useLivePrice';
import { Chip }          from '../components/ui';
import { ShieldAlert, Lock } from 'lucide-react';

const MAX_HISTORY = 8;

export default function Trade() {
  const { user } = useAuth();
  const [watch] = useState(() => {
    try {
      const list = JSON.parse(localStorage.getItem('systra.watchlist.' + (user?.id ?? user?.email ?? 'local')));
      if (Array.isArray(list) && list.length && list.every(s=>typeof s==='string' && s.length)) return list.slice(0,20);
    } catch { /* Storage is optional. */ }
    return ['RELIANCE','TCS','INFY','HDFCBANK','ICICIBANK','SBIN'];
  });
  const request = useRef(0);
  const [symbol,           setSymbol]           = useState('');
  const [data,             setData]             = useState(null);
  const [loading,          setLoading]          = useState(false);
  const [toast,            setToast]            = useState(null);
  const [history,          setHistory]          = useState([]);
  const [portfolioRefresh, setPortfolioRefresh] = useState(0);
  const [initialized,      setInitialized]      = useState(null);
  const [checkingInit,     setCheckingInit]     = useState(true);

  // ── Live trading state (mode + broker come from the shared context) ─────────
  const { mode: tradingMode, brokerLinked, reportBroker, realMoneyArmed, armRealMoney } = useTradingMode();
  const [liveModal,     setLiveModal]     = useState(null);   // pending order
  const [liveLoading,   setLiveLoading]   = useState(false);
  const [liveError,     setLiveError]     = useState(null);   // rejection shown in-modal
  const [armOpen,       setArmOpen]       = useState(false);  // real-money interlock modal

  // ── Live price feed ─────────────────────────────────────────────────────────
  // Subscribes to the currently displayed symbol over the shared WebSocket and
  // returns continuously-updating ticks. Symbol changes are handled inside the
  // hook (unsubscribe old → subscribe new).
  const live = useLivePrice(data?.symbol);

  async function confirmLiveOrder() {
    if (!liveModal) return;
    setLiveLoading(true);
    setLiveError(null);
    try {
      const res = await liveAPI.placeOrder({ ...liveModal, confirmed: true });
      const sbx = res.data?.sandbox ? ' (SANDBOX)' : '';
      setToast({ msg: `Live order placed${sbx}: ${liveModal.side} ${liveModal.qty}×${liveModal.symbol}`, type: 'success' });
      setLiveModal(null);
      setPortfolioRefresh(n => n + 1);
    } catch (err) {
      // Keep the modal open and show why. A rejected real-money order in a
      // toast that fades after 3 seconds is how a 503 reads as "nothing
      // happened" — which is exactly what a kill-switch rejection looked like.
      const d = err.response?.data || {};
      const code = d.error && /^[A-Z_]+$/.test(d.error) ? d.error : d.code;
      setLiveError({
        code,
        message: d.message || (code ? undefined : d.error) || err.message,
        help: REJECTION_HELP[code],
      });
    } finally {
      setLiveLoading(false);
    }
  }

  useEffect(() => {
    async function checkPortfolio() {
      try {
        const res  = await simAPI.getPortfolio();
        const port = res.data?.data ?? res.data ?? {};
        setInitialized(port.initialized === true);
      } catch { setInitialized(false); }
      finally  { setCheckingInit(false); }
    }
    checkPortfolio();
  }, []);

  const showToast = useCallback((msg, type = 'info') => setToast({ msg, type }), []);

  function handleInitialized(portfolio) {
    setInitialized(true);
    setPortfolioRefresh(n => n + 1);
    showToast(`Portfolio ready · ₹${Number(portfolio?.capital ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`, 'success');
  }
  function handleReset(portfolio) {
    setPortfolioRefresh(n => n + 1);
    showToast(`Portfolio reset · ₹${Number(portfolio?.capital ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} restored`, 'info');
  }

  // Deep link: /trade?symbol=RELIANCE (from ⌘K palette / dashboard links).
  // Fetch once after the portfolio-initialized check settles.
  const [searchParams] = useSearchParams();
  const deepLinkDone = useRef('');

  const fetchStock = useCallback(async (sym) => {
    // Guard: only accept valid NSE symbol format (letters, digits, hyphen, &)
    // Reject company names like "Bajaj Consumer Care Ltd"
    const upper = sym.toUpperCase().trim();
    if (!/^[A-Z0-9&.-]{1,30}$/.test(upper)) {
      showToast(`"${sym}" is not a valid NSE symbol. Select from the dropdown.`, 'error');
      return;
    }
    const id = ++request.current;
    setLoading(true); setData(null);
    try {
      const [quoteRes, signalRes] = await Promise.allSettled([
        marketAPI.getQuote(upper), signalAPI.get(upper),
      ]);
      if (id !== request.current) return;
      const quote  = quoteRes.status  === 'fulfilled' ? quoteRes.value.data?.data : null;
      const signal = signalRes.status === 'fulfilled' ? signalRes.value.data      : null;
      if (!quote && !signal) throw new Error(`No data found for "${upper}"`);
      const merged = {
        symbol: upper, price: quote?.price ?? quote?.lastPrice,
        source: quote?.source, fetchedAt: quote?.fetchedAt,
        signal: signal?.signal ?? 'UNAVAILABLE', confidence: signal?.confidence ?? null,
        trend: signal?.regime ?? signal?.trend, rsi: signal?.rsiValue ?? null,
        maFast: signal?.maFast ?? null, maSlow: signal?.maSlow ?? null, zScore: signal?.zScore ?? null,
      };
      setSymbol(upper); setData(merged);
      setHistory(prev => [upper, ...prev.filter(s => s !== upper)].slice(0, MAX_HISTORY));
      const sigType = merged.signal === 'BUY' ? 'success' : merged.signal === 'SELL' ? 'error' : 'info';
      showToast(`${upper} · ${merged.signal}${merged.confidence != null ? ` · ${(merged.confidence * 100).toFixed(0)}% confidence` : ''}`, sigType);
    } catch (err) {
      if (id === request.current) showToast(err.response?.data?.error || err.message || 'Failed', 'error');
    } finally { if (id === request.current) setLoading(false); }
  }, [showToast]);

  useEffect(() => {
    const sym = searchParams.get('symbol');
    if (sym && initialized && deepLinkDone.current !== sym) {
      deepLinkDone.current = sym;
      fetchStock(sym);
    }
  }, [searchParams, initialized, fetchStock]);

  const handleTrade = useCallback(async ({ symbol: sym, action, qty }) => {
    const id = request.current;
    const res = await manualTradeAPI.place(sym, action, qty);
    setPortfolioRefresh(n => n + 1);
    if (id === request.current && symbol === sym) fetchStock(sym);
    showToast(`${action} order placed — ${qty} × ${sym}`, action === 'BUY' ? 'success' : 'error');
    return res;
  }, [fetchStock, showToast, symbol]);

  // Merge the live tick over the one-shot REST quote so the LTP + timestamp
  // update on every WebSocket tick instead of freezing at fetch time.
  const displayData = data
    ? {
        ...data,
        price:     live.price ?? data.price,
        source:    live.isLive ? live.source : data.source,
        fetchedAt: live.ts ?? data.fetchedAt,
      }
    : data;
  // Anything that is not a real-time quote gets a banner. The old check only
  // caught SIM, so a delayed or missing price looked exactly like a live one.
  const priceSrc = String(displayData?.source ?? '').toUpperCase();
  const priceNotice =
    ['SIM', 'SIMULATION'].includes(priceSrc)
      ? 'This is a SIMULATED price, not a market quote. Do not trade on it.'
    : priceSrc === 'UNAVAILABLE' || displayData?.price == null
      ? 'No price available for this symbol — connect Upstox or wait for the data sync.'
    : priceSrc === 'LAST_CLOSE'
      ? 'Showing the last stored closing price, not a live quote.'
    : priceSrc === 'STALE'
      ? 'This quote is stale — the feed has not updated recently.'
    : !/^(LIVE_|UPSTOX|LIVE$)/.test(priceSrc)
      ? 'Quote source unverified.'
    : null;

  const ToastEl = toast && (
    <div style={{ position: 'fixed', bottom: 24, right: 16, zIndex: 9999, maxWidth: 'calc(100vw - 32px)' }}>
      <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />
    </div>
  );

  if (checkingInit) {
    return (
      <AppShell>
        <main className="page-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(100vh - var(--navbar-h))' }}>
          <Loader2 size={20} style={{ color: 'var(--text-muted)', animation: 'spin 1s linear infinite' }} />
        </main>
      </AppShell>
    );
  }

  if (!initialized) {
    return (
      <AppShell>
        <main className="page-content"><CapitalSetup onInitialized={handleInitialized} /></main>
        {ToastEl}
      </AppShell>
    );
  }

  return (
    <AppShell>
      <main className="page-content trade-page-content">

        {/* LIVE (real money) banner — only visible in LIVE mode */}
        <LiveModeBanner active={tradingMode === 'LIVE'} />

        <DeskHeader title="Trade" icon={Layers} subtitle="NSE equities">
          <span className="book-tag">{tradingMode === 'PAPER' ? 'Paper trading' : 'Broker mode'}</span>
          <span className="book-note">{brokerLinked ? 'Upstox connected' : 'Broker offline'}</span>
        </DeskHeader>

        {/* Search + recent */}
        <div style={{ marginBottom: 16 }}>
          <SearchBar onSearch={fetchStock} loading={loading} />
          {history.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              <span className="section-label">Recent:</span>
              {history.map(sym => (
                <Chip key={sym} active={sym === symbol} onClick={() => fetchStock(sym)}>
                  {sym}
                </Chip>
              ))}
            </div>
          )}
        </div>

        {!data && !loading && (
          <>
            <div className="trade-overview">
              <WatchChart key={watch[0]} symbol={watch[0]} />
              <section className="card trade-watch">
                <h2>Market watch</h2>
                <p>Select a stock to open its order ticket.</p>
                <div className="watch-scroll">
                  <MarketWatch symbols={watch} selected={watch[0]} onSelect={fetchStock}/>
                </div>
              </section>
            </div>
            <div className="trade-accounts">
              <PortfolioCard refreshTrigger={portfolioRefresh} onReset={handleReset} />
              <BrokerStatusCard onStatusChange={reportBroker} />
            </div>
          </>
        )}

        {/* ── Main trading layout ── */}
        {(data || loading) && (
          <div className="trade-grid">

            {/* Left column: stock info + chart + portfolio */}
            <div className="trade-left">
              <StockCard data={displayData} loading={loading} onRefresh={symbol ? () => fetchStock(symbol) : undefined} />

              {data?.symbol && <PriceChart symbol={data.symbol} />}

              {priceNotice && (
                <div style={{ padding: '10px 14px', borderRadius: 8, display: 'flex', alignItems: 'flex-start', gap: 10, background: 'color-mix(in srgb, var(--amber) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--amber) 20%, transparent)' }}>
                  <Info size={13} style={{ color: 'var(--amber)', flexShrink: 0, marginTop: 1 }} />
                  <p className="font-mono" style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                    {priceNotice}
                  </p>
                </div>
              )}

              <PortfolioCard refreshTrigger={portfolioRefresh} onReset={handleReset} />
            </div>

            {/* Right column: broker status + order panel (LIVE → real order ticket) */}
            <div className="trade-right" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {tradingMode === 'LIVE' ? (
                realMoneyArmed ? (
                  <LiveOrderPanel
                    symbol={data?.symbol ?? symbol}
                    currentPrice={displayData?.price}
                    onReview={(o) => { setLiveError(null); setLiveModal(o); }}
                    disabled={loading || !brokerLinked || !!priceNotice || !(displayData?.price > 0)}
                  />
                ) : (
                  <div className="card" style={{ padding: 20, border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
                      <ShieldAlert size={16} style={{ color: 'var(--red)' }} />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>Real-money trading is locked</span>
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 14 }}>
                      LIVE mode is on, but order placement is disabled until you arm it. This is a one-time
                      safety step per session — you'll type <b>CONFIRM</b> to unlock the order ticket.
                    </p>
                    <button type="button" onClick={() => setArmOpen(true)} disabled={!brokerLinked}
                      style={{ width: '100%', padding: '11px 0', borderRadius: 9, fontSize: 13.5, fontWeight: 700,
                        cursor: brokerLinked ? 'pointer' : 'not-allowed', opacity: brokerLinked ? 1 : 0.5,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                        background: 'color-mix(in srgb, var(--red) 14%, transparent)',
                        border: '1px solid color-mix(in srgb, var(--red) 45%, transparent)', color: 'var(--red)' }}>
                      <Lock size={14} /> Arm real-money trading
                    </button>
                    {!brokerLinked && (
                      <p className="font-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 8, textAlign: 'center' }}>
                        Connect Upstox first.
                      </p>
                    )}
                  </div>
                )
              ) : (
                <TradePanel
                  symbol={data?.symbol ?? symbol}
                  currentPrice={displayData?.price}
                  onTrade={handleTrade}
                  disabled={loading}
                />
              )}
              <BrokerStatusCard onStatusChange={reportBroker} />
            </div>

          </div>
        )}
      </main>
      {ToastEl}
      <LiveOrderModal
        order={liveModal}
        onConfirm={confirmLiveOrder}
        onCancel={() => { setLiveModal(null); setLiveError(null); }}
        loading={liveLoading}
        error={liveError}
      />
      <RealMoneyArmModal
        open={armOpen}
        onArm={() => { armRealMoney(); setArmOpen(false); showToast('Real-money trading armed for this session', 'success'); }}
        onCancel={() => setArmOpen(false)}
      />
    </AppShell>
  );
}
