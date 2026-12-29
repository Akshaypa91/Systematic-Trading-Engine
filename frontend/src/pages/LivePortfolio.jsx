// src/pages/LivePortfolio.jsx — Phase 3
// Live positions (with exit), funds, holdings/allocation, and the risk +
// emergency controls. Read-only sync from Upstox via /api/live/*.
import { useState, useEffect, useCallback, useRef } from 'react';
import DeskHeader from '../components/DeskHeader';
import Holdings from '../components/Holdings';
import AppShell from '../components/AppShell';
import Toast from '../components/Toast';
import RiskEmergencyPanel from '../components/RiskEmergencyPanel';
import { liveAPI } from '../services/api';
import { useTradingMode } from '../context/TradingModeContext';
import { Wallet, TrendingUp, Layers, LogOut, ShieldOff, Loader2, PieChart } from 'lucide-react';

const num    = (v) => (isFinite(Number(v)) ? Number(v) : 0);
const money  = (v, d = 2) => v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: d })}`;
const signed = (v) => v == null ? '—' : `${v >= 0 ? '+' : ''}₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const pnlColor  = (v) => v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : 'var(--text-secondary)';
// Funds can legitimately be negative (settlement debit) — color by sign so a
// negative cash balance never shows green.
const fundColor = (v) => v == null ? 'var(--text-primary)' : v < 0 ? 'var(--red)' : v > 0 ? 'var(--green)' : 'var(--text-secondary)';
const sum = (arr, key) => (Array.isArray(arr) ? arr.reduce((a, p) => a + num(p[key]), 0) : 0);

function Stat({ label, value, color }) {
  return (
    <div style={{ flex: 1, minWidth: 120 }}>
      <div style={{ fontSize: 9.5, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', marginBottom: 3 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, fontFamily: 'var(--font-mono)', color: color || 'var(--text-primary)' }}>{value}</div>
    </div>
  );
}

// Prominent summary tile for the top-of-page metrics strip.
function SummaryTile({ label, value, sub, color, Icon }) {
  return (
    <div className="card balance-tile" style={{ flex: 1, minWidth: 150, padding: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {Icon && <Icon size={12} style={{ color: color || 'var(--text-muted)' }} />}
        <span style={{ fontSize: 9.5, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{label}</span>
      </div>
      <div style={{ fontSize: 21, fontWeight: 700, fontFamily: 'var(--font-mono)', lineHeight: 1, color: color || 'var(--text-primary)' }}>{value}</div>
      {sub != null && <div style={{ fontSize: 10.5, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{sub}</div>}
    </div>
  );
}

export default function LivePortfolio() {
  const { brokerLinked } = useTradingMode();
  const [sandbox, setSandbox] = useState(null);
  const [missing, setMissing] = useState([]);
  const generation = useRef(0);
  const [positions, setPositions] = useState([]);
  const [funds,     setFunds]     = useState(null);
  const [holdings,  setHoldings]  = useState(null);
  const [loading,   setLoading]   = useState(true);
  const [exiting,   setExiting]   = useState(null);
  const [toast,     setToast]     = useState(null);
  const [syncedAt,  setSyncedAt]  = useState(null);
  const [syncError, setSyncError] = useState(null);   // all three calls failing
  const failCount = useRef(0);                        // drives the backoff
  const onToast = (msg, type = 'info') => setToast({ msg, type });

  const load = useCallback(async () => {
    const id = ++generation.current;
    if (!brokerLinked) {
      setLoading(false); setPositions([]); setHoldings(null); setFunds(null);
      setSyncedAt(null); setSyncError(null); setSandbox(null);
      return;
    }
    const [p, f, h] = await Promise.allSettled([liveAPI.positions(), liveAPI.fundsNormalized(), liveAPI.holdings()]);
    if (generation.current !== id) return;
    setMissing(['Positions','Funds','Holdings'].filter((_,i)=>[p,f,h][i].status === 'rejected'));
    if (p.status === 'fulfilled') setSandbox(p.value.data?.sandbox ?? null);
    if (p.status === 'fulfilled') setPositions(Array.isArray(p.value.data?.data) ? p.value.data.data : []);
    if (f.status === 'fulfilled') setFunds(f.value.data?.data || null);
    if (h.status === 'fulfilled') setHoldings(h.value.data || null);
    if ([p,f,h].every(r => r.status === "fulfilled")) setSyncedAt(new Date());
    setLoading(false);

    // Every call failing means the broker leg is down, not that there is
    // nothing to show. Surface it and back off — a fixed 5s retry against a
    // failing upstream is a self-inflicted denial of service: it filled the
    // console, burned Render's free tier and risked an Upstox rate limit,
    // all while the user saw an empty page with no explanation.
    const failures = [p, f, h].filter(r => r.status === 'rejected');
    if (failures.length) {
      const d = failures[0].reason?.response?.data || {};
      setSyncError({
        code:    d.error || 'UNREACHABLE',
        message: d.message || failures[0].reason?.message || 'Could not reach the broker',
        upstream: d.upstreamStatus || failures[0].reason?.response?.status || null,
      });
      failCount.current += 1;
    } else {
      setSyncError(null);
      failCount.current = 0;
    }
  }, [brokerLinked]);

  // Exponential backoff: 5s → 10s → 20s → 40s, capped at 60s. Resets on the
  // first success, so a transient blip costs one extra wait and a genuine
  // outage settles into one poll a minute instead of twelve.
  useEffect(() => {
    let cancelled = false;
    let timer;
    const tick = async () => {
      if (cancelled) return;
      await load();
      if (cancelled || !brokerLinked) return;
      const delay = Math.min(5000 * 2 ** failCount.current, 60000);
      timer = setTimeout(tick, delay);
    };
    tick();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [load, brokerLinked]);

  async function exit(symbol) {
    setExiting(symbol);
    try { await liveAPI.exitPosition(symbol); onToast(`Exit order sent for ${symbol}`, 'success'); load(); }
    catch (e) { onToast(e.response?.data?.error || 'Exit failed', 'error'); }
    finally { setExiting(null); }
  }

  const hs = holdings?.summary;

  // Derived roll-ups for the summary strip.
  const dayPnl      = sum(positions, 'dayPnl');
  const overallPnl  = sum(positions, 'overallPnl');
  const cash        = funds?.availableCash != null ? num(funds.availableCash) : null;
  const rows = holdings?.holdings || [];
  const netWorth    = cash != null && hs?.currentValue != null ? cash + num(hs.currentValue) : null;   // available cash + holdings value
  const cashLow     = cash != null && cash <= 0;

  return (
    <AppShell>
      <main className="page-content">
        <div className="broker-portfolio">
          <DeskHeader title="Portfolio" icon={Wallet} refresh={load} busy={loading}
            subtitle={syncedAt ? 'Last full sync · ' + syncedAt.toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'}) + ' IST' : 'Upstox account · positions and delivery holdings'}>
            {sandbox && <span className="book-tag">Sandbox routing · account read-only</span>}
          </DeskHeader>
          {/* Summary strip */}
          {brokerLinked && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
              <SummaryTile label="Cash + holdings" Icon={Wallet} color="var(--cyan)"
                value={netWorth == null ? '—' : money(netWorth, 0)}
                sub="Available margin and holdings value" />
              <SummaryTile label="Available margin" Icon={Wallet} color={fundColor(cash)}
                value={money(cash, 0)} sub={cashLow ? 'No free margin' : 'Upstox equity segment'} />
              <SummaryTile label="Day P&L" Icon={TrendingUp} color={pnlColor(dayPnl)}
                value={positions.length ? signed(dayPnl) : '—'} sub="Open positions" />
              <SummaryTile label="Overall P&L" Icon={TrendingUp} color={pnlColor(overallPnl)}
                value={positions.length ? signed(overallPnl) : '—'} sub={missing.includes('Positions') ? 'Sync incomplete' : `${positions.length} positions`} />
            </div>
          )}

          {/* Broker reachable but refusing. Without this the page showed an
              empty portfolio, which reads as "you own nothing" rather than
              "we couldn't ask". Those are very different statements. */}
          {brokerLinked && syncError && (
            <div role="alert" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 16px', borderRadius: 10, marginBottom: 16, background: 'color-mix(in srgb, var(--red) 7%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 26%, transparent)' }}>
              <ShieldOff size={15} style={{ color: 'var(--red)', flexShrink: 0, marginTop: 1 }} />
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--red)', marginBottom: 3 }}>
                  {missing.join(', ')} unavailable{syncError.upstream ? ` — Upstox returned ${syncError.upstream}` : ''}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {syncError.message}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  Some balances, holdings or positions may be stale. Retrying automatically.
                  {syncError.code === 'BROKER_AUTH' && ' Your session was rejected; reconnect Upstox.'}
                </div>
              </div>
            </div>
          )}

          {!brokerLinked && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '12px 16px', borderRadius: 10, marginBottom: 16, background: 'color-mix(in srgb, var(--amber) 7%, transparent)', border: '1px solid color-mix(in srgb, var(--amber) 24%, transparent)' }}>
              <ShieldOff size={15} style={{ color: 'var(--amber)' }} />
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Broker not connected — connect Upstox to sync live positions, funds and holdings.</span>
            </div>
          )}

          <div className="lp-grid">
            {/* LEFT: funds + positions + holdings */}
            <div className="lp-left" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
              {/* Funds */}
              <div className="card" style={{ padding: 16 }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 12, fontFamily: 'var(--font-mono)' }}>Funds</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                  <Stat label="Available margin" value={money(funds?.availableCash)} color={fundColor(funds?.availableCash)} />
                  <Stat label="Used Margin" value={money(funds?.usedMargin)} color="var(--amber)" />
                  <Stat label="Collateral" value={money(funds?.collateral)} />
                  <Stat label="Holdings value" value={money(hs?.currentValue)} />
                  <Stat label="Opening Balance" value={money(funds?.openingBalance)} color={fundColor(funds?.openingBalance)} />
                </div>
              </div>

              {/* Positions */}
              <div className="card" style={{ padding: 0, overflow: 'auto' }}>
                <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--border)' }}>
                  <TrendingUp size={14} style={{ color: 'var(--cyan)' }} />
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>Positions</span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{missing.includes('Positions') || !brokerLinked ? '—' : positions.length}</span>
                </div>
                {positions.length === 0 ? (
                  <div style={{ padding: '36px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, color: 'var(--text-muted)' }}>
                    {loading ? <Loader2 size={18} className="animate-spin" /> : <TrendingUp size={20} style={{ opacity: 0.35 }} />}
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>{loading ? 'Loading positions…' : !brokerLinked || missing.includes('Positions') ? 'Positions unavailable' : 'No open positions'}</span>
                    {!loading && <span className="font-mono" style={{ fontSize: 10.5 }}>Intraday & delivery positions from Upstox appear here.</span>}
                  </div>
                ) : (
                  <table style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                    <thead>
                      <tr style={{ background: 'var(--bg-elevated)', textAlign: 'left' }}>
                        {['Symbol', 'Qty', 'Avg', 'LTP', "Day P&L", 'Overall P&L', 'MTM', ''].map(h => (
                          <th key={h} style={{ padding: '9px 12px', fontSize: 9, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {positions.map(p => (
                        <tr key={p.symbol} style={{ borderTop: '1px solid var(--border)' }}>
                          <td style={{ padding: '9px 12px', fontWeight: 700, color: 'var(--text-primary)' }}>{p.symbol}</td>
                          <td style={{ padding: '9px 12px' }}>{p.qty}</td>
                          <td style={{ padding: '9px 12px' }}>{money(p.avgPrice)}</td>
                          <td style={{ padding: '9px 12px' }}>{money(p.ltp)}</td>
                          <td style={{ padding: '9px 12px', color: pnlColor(p.dayPnl) }}>{signed(p.dayPnl)}</td>
                          <td style={{ padding: '9px 12px', color: pnlColor(p.overallPnl) }}>{signed(p.overallPnl)}</td>
                          <td style={{ padding: '9px 12px', color: pnlColor(p.mtm) }}>{signed(p.mtm)}</td>
                          <td style={{ padding: '9px 12px' }}>
                            {p.qty !== 0 && sandbox === false && !syncError && brokerLinked && (
                              <button onClick={() => { if (window.confirm(`Send a market exit for ${p.symbol} (${Math.abs(p.qty)} shares)?`)) exit(p.symbol); }} disabled={exiting === p.symbol}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, cursor: 'pointer', fontSize: 10.5, fontWeight: 700, background: 'color-mix(in srgb, var(--red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', color: 'var(--red)' }}>
                                {exiting === p.symbol ? <Loader2 size={11} className="animate-spin" /> : <LogOut size={11} />} Exit
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Holdings */}
              <div className="card" style={{ padding: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <Layers size={14} style={{ color: 'var(--purple, var(--cyan))' }} />
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>Holdings</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: rows.length ? 14 : 0 }}>
                  <Stat label="Invested" value={money(hs?.invested)} />
                  <Stat label="Current Value" value={money(hs?.currentValue)} />
                  <Stat label="Today's Gain" value={signed(hs?.todayGain)} color={pnlColor(hs?.todayGain)} />
                  <Stat label="Total Gain" value={signed(hs?.totalGain)} color={pnlColor(hs?.totalGain)} />
                </div>
                {rows.length > 0 ? (
                  <Holdings rows={rows} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 0 2px', color: 'var(--text-muted)' }}>
                    <PieChart size={14} style={{ opacity: 0.5 }} />
                    <span className="font-mono" style={{ fontSize: 11 }}>{!brokerLinked ? 'Connect Upstox to view holdings.' : loading ? 'Loading holdings…' : missing.includes('Holdings') || !holdings ? 'Holdings unavailable.' : 'No delivery holdings in your demat.'}</span>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: risk + emergency */}
            <RiskEmergencyPanel onToast={onToast} readOnly={sandbox !== false || !brokerLinked} />
          </div>
        </div>
      </main>
      {toast && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 50 }}>
          <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />
        </div>
      )}
    </AppShell>
  );
}
