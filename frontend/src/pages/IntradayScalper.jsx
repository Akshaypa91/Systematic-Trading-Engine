// src/pages/IntradayScalper.jsx
// Research tool for the 1-minute VWAP scalper. Reports gross → costs → net
// separately, because on a high-turnover strategy the frictions ARE the result.
// It shows whatever the data says, including a large loss.
import { useState, useCallback } from 'react';
import AppShell from '../components/AppShell';
import SymbolInput from '../components/SymbolInput';
import { backtestAPI } from '../services/api';
import { Play, X, SlidersHorizontal, ListPlus } from 'lucide-react';
import { Button, Card, PageHeader } from '../components/ui';
import './IntradayScalper.css';

const inr  = (v) => (v == null ? '—' : `${v < 0 ? '−' : ''}₹${Math.abs(Number(v)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const pnlC = (v) => (v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : 'var(--text-secondary)');

export default function IntradayScalper() {
  const [symbols, setSymbols] = useState(['RELIANCE', 'TCS', 'HDFCBANK']);
  const [draft,   setDraft]   = useState('');
  const [costBps, setCostBps] = useState(18);
  const [res,     setRes]     = useState(null);
  const [loading, setLoad]    = useState(false);
  const [err,     setErr]     = useState(null);

  const [confirmRecovery, setRecovery] = useState(false);
  const valid = costBps !== '' && Number.isFinite(Number(costBps)) && Number(costBps) >= 0;
  const run = useCallback(async () => {
    setLoad(true); setErr(null); setRes(null);
    try {
      const r = await backtestAPI.intraday({ symbols, costBps: Number(costBps), confirmRecovery });
      setRes(r.data);
    } catch (e) {
      setErr(e.response?.data?.error || 'Backtest failed');
    } finally { setLoad(false); }
  }, [symbols, costBps, confirmRecovery]);

  // Only ever called from SymbolInput's onSelect, so `s` came from the
  // instrument master and is a real listed symbol.
  const addSymbol = (s) => {
    const up = String(s || '').toUpperCase().trim();
    if (up && !symbols.includes(up) && symbols.length < 10) setSymbols([...symbols, up]);
    setDraft('');
  };

  const t = res?.totals;
  const changed = res && (Number(costBps) !== res.costBps || !valid ||
    confirmRecovery !== res.confirmRecovery ||
    [...res.perSymbol.map(r => r.symbol), ...(res.skipped || [])].sort().join() !== [...symbols].sort().join());

  return (
    <AppShell>
      <main className="page-content intraday-desk" style={{ maxWidth: 1280 }}>
        <PageHeader title="Intraday Scalper" subtitle="VWAP mean reversion · 1-minute candles · Long only"
          action={<span className="scalp-mode">Backtest only</span>} />
        <div className="scalp-tools">
          <Card padding={18}>
            <h2><ListPlus size={17}/> Instruments <small>{symbols.length} / 10</small></h2>
            <SymbolInput value={draft} onChange={setDraft} onSelect={addSymbol}
              disabled={loading || symbols.length >= 10} placeholder="Search NSE stocks" />
            <div className="scalp-chips">
              {symbols.map(s => (
                <button key={s} disabled={loading} onClick={() => setSymbols(symbols.filter(x => x !== s))}
                  aria-label={`Remove ${s}`}>{s}<X size={14} /></button>
              ))}
            </div>
            <p>{symbols.length === 0 ? 'Select at least one stock.' : symbols.length === 10
              ? 'Remove a stock to add another.' : 'Choose a search result to add it. Select a chip to remove it.'}</p>
          </Card>
          <Card padding={18}>
            <h2><SlidersHorizontal size={17}/> Simulation settings</h2>
            <div className="scalp-options">
              <label>Entry rule
                <select className="input" disabled={loading} value={confirmRecovery ? 'recovery' : 'base'}
                  onChange={e => setRecovery(e.target.value === 'recovery')}>
                  <option value="base">VWAP + EMA</option>
                  <option value="recovery">VWAP + EMA + recovery</option>
                </select>
              </label>
              <label>Round-trip cost (bps)
                <input className="input" type="number" min="0" step="any" disabled={loading}
                  value={costBps} aria-invalid={!valid} onChange={e => setCostBps(e.target.value)} />
              </label>
            </div>
            <div className="scalp-actions">
              <p role="status">{valid ? `${Number(costBps) / 100}% per round trip` : 'Enter a cost of zero or more.'}</p>
              <Button variant="primary" icon={Play} loading={loading} disabled={!valid || !symbols.length || loading}
                onClick={run}>{loading ? 'Running…' : 'Run backtest'}</Button>
            </div>
          </Card>
        </div>
        <Card className="scalp-guide" padding={18}>
          <div><b>01 · Signal</b><p>Price is at least the configured ATR distance below session VWAP and the fast EMA exceeds the slow EMA.
            {confirmRecovery && ' The close must also exceed the previous minute’s high.'}</p></div>
          <div><b>02 · Entry</b><p>Use the next minute’s open only if the gap to the target still covers the cost threshold.</p></div>
          <div><b>03 · Exit</b><p>Exit at the stop, VWAP target, reversal signal or session cutoff. If both levels are touched, the stop takes priority.</p></div>
        </Card>
        {!t && !err && <p className="scalp-note" role="status">{loading
          ? 'Loading minute candles and testing each symbol…'
          : 'Connect Upstox to test up to 30 days of minute history. The simulation excludes execution latency.'}</p>}
          {err && (
            <div style={{ padding: '12px 16px', borderRadius: 10, marginBottom: 16, fontSize: 12, color: 'var(--red)',
              background: 'color-mix(in srgb, var(--red) 7%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 24%, transparent)' }}>{err}</div>
          )}

          {t && (
            <>
              <div className="scalp-note">
                <strong>Last run · {res.confirmRecovery ? 'Recovery' : 'VWAP + EMA'}</strong>
                {' · '}{res.costBps} bps cost · {res.requiredMoveBps} bps minimum move · {inr(res.capitalPerTrade)} per trade
                {' · '}Square-off {String(res.squareOff).padStart(4, '0').replace(/(..)$/, ':$1')} IST
                {changed && <p role="status">Settings changed. Run again to update these results.</p>}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                {[
                  ['Trades', t.trades, 'var(--text-primary)'],
                  ['Win rate', t.trades ? `${t.winRatePct}%` : '—', 'var(--text-primary)'],
                  ['Gross P&L', inr(t.gross), pnlC(t.gross)],
                  ['Costs', inr(-Math.abs(t.cost)), 'var(--amber)'],
                  ['NET P&L', inr(t.net), pnlC(t.net)],
                ].map(([label, val, color], i) => (
                  <div key={label} className="card" style={{ flex: 1, minWidth: 130, padding: 14 }}>
                    <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', marginBottom: 5 }}>{label}</div>
                    <div style={{ fontSize: i === 4 ? 21 : 17, fontWeight: 700, fontFamily: 'var(--font-mono)', color }}>{val}</div>
                  </div>
                ))}
              </div>

              <p className="scalp-note">{res.verdict} {t.trades > 0 && <>Average net per trade <b>{inr(t.net / t.trades)}</b>.</>}
                {t.gross > 0 && <> Costs consumed {t.costDragPct}% of gross profit.</>}</p>

              <div className="card" style={{ padding: 0, overflow: 'auto' }}>
                <table style={{ width: '100%', minWidth: 760, borderCollapse: 'collapse', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-elevated)', textAlign: 'left' }}>
                      {['Symbol', 'Sessions', 'Trades', 'Win%', 'Gross', 'Costs', 'Net', 'Avg held', 'Buy & hold'].map(h => (
                        <th key={h} style={{ padding: '9px 12px', fontSize: 11, letterSpacing: '0.05em', textTransform: 'uppercase',
                          color: 'var(--text-muted)', fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {res.perSymbol.map(r => (
                      <tr key={r.symbol} style={{ borderTop: '1px solid var(--border)' }}>
                        <td style={{ padding: '9px 12px', fontWeight: 700, color: 'var(--text-primary)' }}>{r.symbol}</td>
                        <td>{r.sessions}</td>
                        <td style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>{r.trades}</td>
                        <td style={{ padding: '9px 12px', color: 'var(--text-secondary)' }}>{r.trades ? `${r.winRatePct}%` : '—'}</td>
                        <td style={{ padding: '9px 12px', color: pnlC(r.gross) }}>{inr(r.gross)}</td>
                        <td style={{ padding: '9px 12px', color: 'var(--amber)' }}>{inr(-Math.abs(r.cost))}</td>
                        <td style={{ padding: '9px 12px', fontWeight: 700, color: pnlC(r.net) }}>{inr(r.net)}</td>
                        <td style={{ padding: '9px 12px', color: 'var(--text-muted)' }}>{r.avgHeldBars} bars</td>
                        <td style={{ padding: '9px 12px', color: pnlC(r.buyHoldNet) }}>{inr(r.buyHoldNet)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {res.skipped?.length > 0 && (
                  <div style={{ padding: '8px 12px', borderTop: '1px solid var(--border)', fontSize: 10, color: 'var(--text-dim)' }}>
                    Skipped (missing or insufficient history) · {res.skipped.join(', ')}
                  </div>
                )}
              </div>
            </>
          )}

      </main>
    </AppShell>
  );
}
