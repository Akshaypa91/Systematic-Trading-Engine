import { useState, useEffect, useRef, useCallback } from 'react';
import { signalSource } from '../utils/research.mjs';
import AppShell from '../components/AppShell';
import { useWS } from '../context/WSContext';
import { simAPI } from '../services/api';
import DeskHeader from '../components/DeskHeader';
import DataTable from '../components/ui/DataTable';
import { inr, price, colorOf } from '../utils/format';
import SignalCard from '../components/SignalCard';
import LiveEquityChart from '../components/LiveEquityChart';
import Toast from '../components/Toast';
import {
  IndianRupee, TrendingUp, Activity, BarChart2,
  Play, Square, Shield, Zap,
  AlertCircle, ArrowUpRight, ArrowDownRight
} from 'lucide-react';

// ── Safe number helpers ───────────────────────────────────────────────────────
const n   = (v, fallback = 0) => (isFinite(Number(v)) ? Number(v) : fallback);
const fmt = (v, dec = 0) => n(v).toLocaleString('en-IN', { maximumFractionDigits: dec, minimumFractionDigits: dec });
const pct = (v, dec = 2) => `${n(v) >= 0 ? '+' : ''}${n(v).toFixed(dec)}%`;

// ── Data source badge ─────────────────────────────────────────────────────────
function SourceBadge({ source }) {
  const cfg = {
    LIVE: { label: 'Market quotes', dot: 'var(--green)',  bg: 'color-mix(in srgb, var(--green) 8%, transparent)' },
    LIVE_NSE:    { label: 'NSE',  dot: 'var(--amber)',  bg: 'color-mix(in srgb, var(--amber) 8%, transparent)' },
    SESSION_CLOSED: {label:'Session closed',dot:'var(--text-secondary)',bg:'var(--bg-elevated)'},
    SIM:         { label: 'Simulated quotes',  dot: 'var(--text-muted)', bg: 'var(--bg-elevated)' },
  }[source] || { label: source || 'SIM', dot: 'var(--text-muted)', bg: 'var(--bg-elevated)' };

  return (
    <span className="font-mono" style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontSize: 9, fontWeight: 600, padding: '2px 6px', borderRadius: 4,
      background: cfg.bg, color: cfg.dot,
      border: `1px solid color-mix(in srgb, ${cfg.dot} 20%, transparent)`,
    }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: cfg.dot, flexShrink: 0 }} />
      {cfg.label}
    </span>
  );
}

// ── Portfolio stat card ───────────────────────────────────────────────────────
function StatCard({ label, value, sub, color, Icon, delay = 0, loading = false }) {
  return (
    <div className="card fade-up" style={{ padding: 20, position: 'relative', overflow: 'hidden', animationDelay: `${delay}s` }}>
      <div style={{ position: 'absolute', top: -24, right: -24, width: 80, height: 80, borderRadius: '50%',
        background: `radial-gradient(circle, color-mix(in srgb, ${color} 12%, transparent), transparent 70%)`, pointerEvents: 'none' }} />
      <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
        <span className="section-label">{label}</span>
        {Icon && (
          <div style={{ width: 28, height: 28, borderRadius: 8, background: `color-mix(in srgb, ${color} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 20%, transparent)`,
            display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon size={13} style={{ color }} />
          </div>
        )}
      </div>
      {loading ? (
        <div className="skeleton" style={{ height: 26, borderRadius: 6 }} />
      ) : (
        <div className="num-flip" style={{ fontSize: 22, fontWeight: 700, color, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
          {value ?? '—'}
        </div>
      )}
      {sub && <div className="font-mono" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 8 }}>{sub}</div>}
    </div>
  );
}

// ── Signal mix bar ────────────────────────────────────────────────────────────
function SignalMixBar({ signals }) {
  const safe = signals.filter(s=>['BUY','SELL','HOLD'].includes(s?.signal));
  const buy   = safe.filter(s => s?.signal === 'BUY').length;
  const sell  = safe.filter(s => s?.signal === 'SELL').length;
  const hold  = safe.length - buy - sell;
  const total = safe.length || 1;
  return (
    <div className="card signal-mix" style={{ padding: '12px 20px', display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
      <span className="section-label" style={{ flexShrink: 0 }}>Signal Mix</span>
      <div style={{ flex: 1, height: 6, borderRadius: 99, background: 'var(--bg-elevated)', overflow: 'hidden', display: 'flex' }}>
        <div style={{ width: `${(buy / total) * 100}%`, background: 'var(--green)', transition: 'width 0.5s', height: '100%' }} />
        <div style={{ width: `${(sell / total) * 100}%`, background: 'var(--red)', transition: 'width 0.5s', height: '100%' }} />
        <div style={{ flex: 1, background: hold ? 'var(--amber)' : 'transparent', height: '100%', opacity: 0.6 }} />
      </div>
      <div className="flex gap-4 font-mono" style={{ fontSize: 11, flexShrink: 0 }}>
        <span style={{ color: 'var(--green)' }}>Buy {buy}</span>
        <span style={{ color: 'var(--red)' }}>Sell {sell}</span>
        <span style={{ color: 'var(--amber)' }}>Hold {hold}</span>
      </div>
    </div>
  );
}

// ── Open position row ─────────────────────────────────────────────────────────
function PositionRow({ sym, pos }) {
  if (!pos) return null;
  const qty    = n(pos.qty);
  const entry  = n(pos.entryPrice ?? pos.avgPrice);
  const curr   = n(pos.currentPrice ?? pos.ltp ?? pos.lastPrice);
  const isShort = String(pos.side || '').toUpperCase() === 'SELL' || qty < 0;
  const havePrice = curr > 0;   // no live quote → don't fabricate a -100% loss
  // Prefer an explicit P&L field (any of several shapes); otherwise derive it
  // from qty × price move. Deriving is essential — the sim portfolio doesn't
  // always send unrealizedPnl, which made every row read ₹0 (and a 0 P&L
  // falsely colored losers green). But only derive when we actually have a
  // current price; otherwise show "—" rather than a bogus total loss.
  const rawPnl = [pos.unrealizedPnl, pos.unrealizedPnL, pos.pnl, pos.openPnl]
    .find(v => isFinite(Number(v)) && Number(v) !== 0);
  const move   = (curr - entry) * Math.abs(qty);
  const pnl    = rawPnl != null ? Number(rawPnl)
               : (entry > 0 && havePrice ? (isShort ? -move : move) : null);
  const pctVal = entry > 0 && havePrice ? ((curr - entry) / entry * 100) * (isShort ? -1 : 1) : null;
  const pnlPct = pctVal == null ? '—' : pctVal.toFixed(2);
  const known  = pnl != null;
  const green  = known ? (pnl > 0 || (pnl === 0 && (pctVal ?? 0) >= 0)) : true;
  const Icon   = green ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="card-elevated trade-row" style={{ padding: '12px 14px', borderRadius: 10 }}>
      <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>{sym}</span>
        <div className="flex items-center gap-1 font-mono" style={{ fontSize: 12, fontWeight: 600, color: !known ? 'var(--text-muted)' : green ? 'var(--green)' : 'var(--red)' }}>
          {known ? (
            <>
              <Icon size={12} />
              {pnl >= 0 ? '+' : '−'}₹{Math.abs(pnl).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              <span style={{ fontSize: 10, opacity: 0.7 }}>({pnlPct}%)</span>
            </>
          ) : (
            <span title="No live price — market closed or symbol unresolved">— <span style={{ fontSize: 10, opacity: 0.7 }}>(no quote)</span></span>
          )}
        </div>
      </div>
      <div className="font-mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
        {pos.qty ?? 0} shares · Entry ₹{entry > 0 ? entry.toLocaleString('en-IN') : '—'} → ₹{curr > 0 ? curr.toLocaleString('en-IN') : '—'}
      </div>
      <div className="flex gap-3 font-mono" style={{ fontSize: 10, marginTop: 5 }}>
        <span style={{ color: 'color-mix(in srgb, var(--red) 70%, transparent)' }}>SL {n(pos.stopLoss) > 0 ? `₹${n(pos.stopLoss).toLocaleString('en-IN')}` : '—'}</span>
        <span style={{ color: 'color-mix(in srgb, var(--green) 70%, transparent)' }}>TP {n(pos.takeProfit) > 0 ? `₹${n(pos.takeProfit).toLocaleString('en-IN')}` : '—'}</span>
        {pos.source && <SourceBadge source={pos.source} />}
      </div>
    </div>
  );
}

const fillColumns = [
  {key:'symbol',label:'Stock'},
  {key:'action',label:'Side'},
  {key:'qty',label:'Qty',align:'right'},
  {key:'price',label:'Fill price',align:'right',render:r=>price(r.price)},
  {key:'pnl',label:'P&L',align:'right',render:r=><span style={{color:colorOf(r.pnl)}}>{r.pnl == null?'—':inr(r.pnl,{sign:true,decimals:2})}</span>},
  {key:'executedAt',label:'Filled (IST)',render:r=>new Date(r.executedAt).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})},
  {key:'priceSource',label:'Source'},
];

export default function LiveTrading() {
  const { signals: wsSigs, lastTick, status } = useWS();
  const [equityData,setEquityData] = useState([]);
  const [portfolio,setPortfolio] = useState(null);
  const [running,setRunning] = useState(null);
  const [loading,setLoading] = useState(false);
  const [portLoading,setPortLoading] = useState(true);
  const [filter,setFilter] = useState('ALL');
  const [toast,setToast] = useState(null);
  const [error,setError] = useState('');
  const [snapshot,setSnapshot] = useState([]);
  const inFlight = useRef(false);
  const showToast = (msg,type='info') => setToast({msg,type});
  const trades = portfolio?.trades || [];
  const signals = (status === 'connected' && wsSigs?.length && running ? wsSigs : snapshot)
    .map(s=>({...s,source:!running && s.source==='LIVE' ? 'STALE' : signalSource(s)}));
  const sources = new Set(signals.map(s=>s.source));
  const dataSource = sources.size > 1 ? 'Mixed quotes' : signals[0]?.source || 'Awaiting data';

  // The signal engine has a separate in-memory book. Only the DB portfolio
  // supplies account balances, fills and equity samples for this screen.
  const fetchREST = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const [port, feed] = await Promise.allSettled([simAPI.getPortfolio(), simAPI.getSignals()]);
      if (feed.status === 'fulfilled') {
        setSnapshot(feed.value.data.signals || []);
        setRunning(feed.value.data.status?.running ?? null);
      } else setRunning(null);
      if (port.status !== 'fulfilled') throw new Error('Portfolio sync failed. Displayed values may be stale.');
      const data = port.value.data.data;
      setPortfolio(data?.initialized ? data : null);
      if (!data?.initialized) {
        setEquityData([]);
        setError('Set starting capital in Trade to track your paper account.');
        return;
      }
      const curve = await simAPI.getEquity();
      const samples = curve.data.data || [];
      const step = Math.max(1, Math.ceil(samples.length/150));
      setEquityData(samples.filter((_,i)=>i%step===0 || i===samples.length-1).map(p=>({
        t:new Date(p.t).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'}),
        equity:Number(p.equity)/1000,
      })));
      setError(data.historyAvailable === false ? 'Trade history unavailable.' :
        feed.status === 'rejected' ? 'Signal feed unavailable.' : '');
    } catch (err) {
      setError(err.response ? 'Equity history unavailable.' : err.message);
    } finally {
      inFlight.current = false;
      setPortLoading(false);
    }
  }, []);

  useEffect(()=>{
    fetchREST();
    const id = setInterval(fetchREST, 10000);
    return ()=>clearInterval(id);
  },[fetchREST]);

  async function handleStart() {
    setLoading(true);
    try {
      await simAPI.startEngine({ intervalMs: 4000 });
      setRunning(true);
      showToast('Simulation engine started', 'success');
      fetchREST();
    } catch {
      showToast('Failed to start engine', 'error');
    }
    setLoading(false);
  }

  async function handleStop() {
    try {
      await simAPI.stopEngine();
      setRunning(false);
      showToast('Engine stopped', 'info');
    } catch {
      showToast('Failed to stop engine', 'error');
    }
  }

  // Safe portfolio values — handle BOTH the WS-normalised shape (equity,
  // totalReturn, openPnl, openPositions) and the REST /sim/portfolio shape
  // (totalValue, totalPnLPct, unrealizedPnL, positions). Missing keys caused
  // Total Return to read 0% and positions to show empty.
  const positionsObj   = portfolio?.openPositions ?? portfolio?.positions ?? {};
  const openPnl        = n(portfolio?.openPnl ?? portfolio?.unrealizedPnL);
  const initCap        = n(portfolio?.initialCapital, 1000000);
  const equity         = n(portfolio?.equity ?? portfolio?.totalValue ?? (portfolio?.capital != null ? portfolio.capital + openPnl : undefined) ?? portfolio?.capital);
  const totalReturn    = n(portfolio?.totalReturn ?? portfolio?.totalReturnPct ?? portfolio?.totalPnLPct
    ?? (initCap ? ((equity - initCap) / initCap) * 100 : 0));
  const totalPnl       = n(portfolio?.totalPnl ?? portfolio?.totalPnL);
  const openPosCount   = Object.keys(positionsObj).length;
  const retColor       = totalReturn >= 0 ? 'var(--green)' : 'var(--red)';

  const closed = trades.filter(t=>t.action === 'SELL' && t.pnl != null);
  const winTrades = closed.filter(t=>n(t.pnl)>0).length;
  const losses = closed.filter(t=>n(t.pnl)<0).length;
  const winRate        = closed.length ? ((winTrades / closed.length) * 100).toFixed(0) : null;
  const filteredSig    = filter === 'ALL' ? signals : signals.filter(s => s?.signal === filter);
  const openPositions  = Object.entries(positionsObj);

  return (
    <AppShell>
      <main className="page-content paper-desk">
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <DeskHeader title="Paper engine" icon={Activity} subtitle="Simulated account · no real money" refresh={fetchREST} busy={portLoading}>
          <SourceBadge source={dataSource}/>
          <span className="book-note">{running == null ? 'Checking signals' : running ? 'Signals running' : 'Signals stopped'}</span>
          {lastTick && <span className="book-note">{new Date(lastTick).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'})} IST</span>}
          {running != null && <button disabled={loading} className="btn btn-ghost" onClick={running?handleStop:handleStart}>
            {running?<Square size={13}/>:<Play size={13}/>}{running?'Stop signals':'Start signals'}
          </button>}
        </DeskHeader>
        {error && <div className="book-warning" role="status">{error}</div>}

        {portfolio?.estimatedSymbols?.length > 0 && <div className="book-warning" role="status">
          Estimated equity and P&amp;L. Fresh quotes unavailable for {portfolio.estimatedSymbols.join(', ')}. The chart shows the last confirmed values.
        </div>}
        {/* ── Signal mix bar ─────────────────────────────────────────────── */}
        <SignalMixBar signals={signals} />

        {/* ── Stats row ──────────────────────────────────────────────────── */}
        <div className="paper-stats">
          <StatCard label="Portfolio Equity" color="var(--cyan)" loading={portLoading}
            value={portfolio ? `₹${fmt(equity)}` : '—'}
            sub={portfolio ? `Initial ${inr(initCap)}` : ''}
            Icon={IndianRupee} delay={0} />
          <StatCard label="Total Return" color={portfolio ? retColor : 'var(--cyan)'} loading={portLoading}
            value={portfolio ? pct(totalReturn) : '—'}
            sub={portfolio ? `P&L ₹${fmt(totalPnl)}` : ''}
            Icon={TrendingUp} delay={0.05} />
          <StatCard label="Open Positions" color="var(--amber)" loading={portLoading}
            value={portfolio ? openPosCount : '—'}
            sub={portfolio ? `Open P&L ₹${fmt(openPnl)}` : ''}
            Icon={Activity} delay={0.10} />
          <StatCard label="Recent win rate" color="var(--purple)"
            value={winRate != null ? `${winRate}%` : '—'}
            sub={portfolio?.historyAvailable === false ? 'History unavailable' : closed.length ? `${winTrades} wins · ${losses} losses · ${closed.length} exits` : 'No closed trades'}
            Icon={BarChart2} delay={0.15} />
        </div>

        {/* ── Equity + Positions ─────────────────────────────────────────── */}
        {/* dash-grid-2 handles columns responsively (stacks <1200px) — never
            override its template inline or phones get crushed side-by-side */}
        <div className="dash-grid-2" style={{ gap: 16, marginBottom: 20 }}>
          <div className="card fade-up stagger-1" style={{ padding: 20 }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
              <div>
                <div className="section-label" style={{ marginBottom: 4 }}>Paper equity</div>
                <p className="font-mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>Account value · IST</p>
              </div>
              {equityData.length > 0 && (
                <span className="font-mono" style={{ fontSize: 10, padding: '2px 8px', borderRadius: 5, background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                  {equityData.length} pts
                </span>
              )}
            </div>
            <LiveEquityChart data={equityData} initialCapital={initCap || 1000000} />
          </div>

          <div className="card fade-up stagger-2" style={{ padding: 20 }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
              <div className="flex items-center gap-2">
                <Shield size={13} style={{ color: 'var(--text-muted)' }} />
                <span className="section-label">Open Positions</span>
              </div>
              <span className="font-mono" style={{ fontSize: 10, padding: '2px 8px', borderRadius: 5, background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                {openPositions.length}
              </span>
            </div>

            {openPositions.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 200, gap: 8 }}>
                <BarChart2 size={24} style={{ color: 'var(--text-muted)', opacity: 0.3 }} />
                <p className="font-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>No open positions</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto', maxHeight: 280 }}>
                {openPositions.map(([sym, pos]) => <PositionRow key={sym} sym={sym} pos={pos} />)}
              </div>
            )}
          </div>
        </div>

        {/* ── Signals + Trades ───────────────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 16 }}>
          {/* Signals */}
          <div className="card fade-up stagger-3" style={{ padding: 20 }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
              <div className="flex items-center gap-2">
                <span className="live-dot" style={{ width: 6, height: 6 }} />
                <span className="section-label">Signals</span>
                <span className="font-mono" style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                  {filteredSig.length}
                </span>
              </div>
              <div className="flex gap-1">
                {['ALL', 'BUY', 'SELL', 'HOLD'].map(f => {
                  const fc = { ALL: 'var(--cyan)', BUY: 'var(--green)', SELL: 'var(--red)', HOLD: 'var(--amber)' }[f];
                  return (
                    <button key={f} onClick={() => setFilter(f)} className="font-mono"
                      aria-pressed={filter === f}
                      style={{ padding: '2px 8px', borderRadius: 5, fontSize: 9, fontWeight: 600, cursor: 'pointer',
                        border: `1px solid ${filter === f ? `color-mix(in srgb, ${fc} 33%, transparent)` : 'var(--border)'}`,
                        background: filter === f ? `color-mix(in srgb, ${fc} 7%, transparent)` : 'transparent',
                        color: filter === f ? fc : 'var(--text-muted)' }}>
                      {f}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredSig.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '48px 0', gap: 8 }}>
                <AlertCircle size={22} style={{ color: 'var(--text-muted)', opacity: 0.3 }} />
                <p className="font-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {running ? 'Waiting for matching signals…' : 'Start the engine'}
                </p>
              </div>
            ) : (
              <div className="scroll-y" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8, overflowY: 'auto', maxHeight: 400 }}>
                {filteredSig.map(s => s && <SignalCard key={s.symbol} signal={s} onTrade={fetchREST} />)}
              </div>
            )}
          </div>

          {/* Trades */}
          <div className="card fade-up stagger-4" style={{ padding: 20 }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
              <div className="flex items-center gap-2">
                <Activity size={13} style={{ color: 'var(--text-muted)' }} />
                <span className="section-label">Recent paper fills</span>
              </div>
              <div className="flex items-center gap-2 font-mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                {trades.length > 0 && (
                  <><span style={{ color: 'var(--green)' }}>{winTrades}W</span>/<span style={{ color: 'var(--red)' }}>{losses}L</span></>
                )}
                <span style={{ padding: '2px 8px', borderRadius: 5, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>{trades.length}</span>
              </div>
            </div>

            {trades.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '48px 0', gap: 8 }}>
                <Zap size={22} style={{ color: 'var(--text-muted)', opacity: 0.3 }} />
                <p className="font-mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{portfolio?.historyAvailable === false ? 'History unavailable' : 'No paper fills yet'}</p>
              </div>
            ) : (
              <DataTable rows={trades} columns={fillColumns} sortable pageSize={10} rowKey={r=>r.id}/>
            )}
          </div>
        </div>
      </main>

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 9999 }}>
          <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />
        </div>
      )}
    </AppShell>
  );
}
