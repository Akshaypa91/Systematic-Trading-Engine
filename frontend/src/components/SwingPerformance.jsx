// src/components/SwingPerformance.jsx
// Monthly scorecard for the swing scanner, computed from real prices.
//
// Win rate is shown NEXT TO the number that gives it meaning: the breakeven win
// rate implied by the actual reward:risk. With a 0.7:1 payoff you need ~59% just
// to stand still, so a "60% win rate" headline on its own would be misleading —
// which is exactly why the two are never separated here.
import { useEffect, useState } from 'react';
import { swingAPI } from '../services/api';
import { RefreshCw, Trophy, AlertTriangle } from 'lucide-react';

const MONTH_LABEL = (m) => {
  const [y, mo] = String(m || '').split('-');
  const d = new Date(Number(y), Number(mo) - 1, 1);
  // Never render "Invalid Date" at the user — if the bucket key is unparseable,
  // show the raw key so the problem is visible and debuggable instead of noise.
  return isNaN(d) ? (m || '—') : d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};

function Cell({ children, style }) {
  return <td style={{ padding: '9px 10px', fontFamily: 'var(--font-mono)', fontSize: 11.5, ...style }}>{children}</td>;
}

// Older deployments only support the synchronous refresh=1 endpoint.
// Avoid duplicate calls across remounts and never score an unfinished session.
let legacyRequest;
let nextLegacyCheck = 0;
function checkLegacy(report) {
  if (report.autoScore || 'scoring' in report) return;
  const now = Date.now();
  const ist = new Date(now + 330 * 60000);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (minutes >= 555 && minutes < 935) return;
  if (legacyRequest) return legacyRequest;
  if (now < nextLegacyCheck || !(report.overall?.unscored || report.overall?.open)) return;
  nextLegacyCheck = now + 30 * 60000;
  legacyRequest = swingAPI.performance(true).finally(() => { legacyRequest = null; });
  return legacyRequest;
}

export default function SwingPerformance() {
  const [data, setData]       = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const job = data?.scoring;
  const scoring = busy || job?.running;

  useEffect(() => {
    let cancelled = false;
    let timer;
    async function load() {
      try {
        const response = await swingAPI.performance();
        if (cancelled) return;
        setData(response.data);
        setError('');
        const pending = checkLegacy(response.data);
        if (pending) {
          setBusy(true);
          try {
            const updated = await pending;
            if (!cancelled) setData(updated.data);
          } finally {
            if (!cancelled) setBusy(false);
          }
        }
        if (!cancelled) timer = setTimeout(load, response.data.scoring?.running ? 2000 : 60000);
      } catch {
        if (!cancelled) {
          setError('Refresh interrupted. Retrying automatically.');
          timer = setTimeout(load, 15000);
        }
      }
    }
    load();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [reload]);

  async function rescore() {
    setBusy(true);
    try {
      if (!('scoring' in data)) {
        await swingAPI.performance('all');
        setReload(value => value + 1);
        return;
      }
      const response = await swingAPI.scorePerformance();
      setData(previous => ({ ...previous, scoring: response.data.scoring }));
      setReload(value => value + 1);
    } catch {
      setError('Could not confirm scoring. Refresh to check progress.');
    } finally {
      setBusy(false);
    }
  }

  const o = data?.overall;
  if (error && !o) return <div className="card" role="alert">{error}{' '}
    <button className="btn btn-ghost" onClick={() => setReload(value => value + 1)}>Refresh</button>
  </div>;
  if (!o || o.signals === 0) return null;

  const legacy = o.flat == null;
  const expColor = o.avgR == null ? 'var(--text-muted)' : o.avgR > 0 ? 'var(--green)' : 'var(--red)';

  return (
    <div className="card" style={{ padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
        <Trophy size={14} style={{ color: 'var(--cyan)' }} />
        <span className="section-label">Swing Performance</span>
        <button
          onClick={rescore}
          disabled={scoring}
          className="btn btn-ghost"
          style={{ marginLeft: 'auto', fontSize: 11, padding: '4px 10px' }}
        >
          <RefreshCw size={11} style={{ animation: scoring ? 'spin 1s linear infinite' : 'none' }} />
          {scoring ? 'Scoring…' : 'Re-score'}
        </button>
      </div>
      <p style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 12, lineHeight: 1.5 }}>
        Each signal is given {data.horizonBars} trading session{data.horizonBars === 1 ? '' : 's'} to reach its target,
        using daily bars. Unresolved signals are excluded from win rate and expectancy. {legacy ? 'This server counts flat exits as losses and uses planned levels for breakeven.' : 'Payoff and breakeven require both wins and losses.'} A bar touching both target and stop counts as a stop — daily data can't prove which came first.
      </p>

      {error && <p role="alert">{error}</p>}
      <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
        {data.autoScore ? 'Automatic scoring active · Open signals checked after market close'
          : 'Older server · Pending signals checked automatically outside market hours while this page is open'}
      </p>
      {job && <p role="status" style={{ fontSize: 12, marginBottom: 12 }}>
        {job.error || `${job.running ? 'Scoring' : 'Last run'} · ${job.checked + job.failed} of ${job.total} processed · ${job.resolved} resolved`}
        {job.failed > 0 && ` · ${job.failed} could not be verified or saved. Previous values kept. Pending signals retry automatically.`}
      </p>}
      <p style={{ fontSize: 12, marginBottom: 10, color: 'var(--text-secondary)' }}>
        {o.wins} wins · {o.losses} losses · {o.flat ?? '—'} flat · {o.open} open · {o.unscored} unscored
        {o.signals === 1000 && ' · Latest 1,000 signals'}
      </p>
      {/* Headline row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, marginBottom: 12 }}>
        <div className="mini-tile" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)', letterSpacing: '0.06em' }}>WIN RATE</span>
          <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
            {o.winRatePct != null ? `${o.winRatePct}%` : '—'}
          </span>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
            {o.breakevenWinRatePct != null ? `breakeven ${o.breakevenWinRatePct}%` : `${o.decided} resolved`}
          </span>
        </div>
        <div className="mini-tile" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)', letterSpacing: '0.06em' }}>EXPECTANCY</span>
          <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: expColor }}>
            {o.avgR != null ? `${o.avgR > 0 ? '+' : ''}${o.avgR}R` : '—'}
          </span>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>per trade</span>
        </div>
        <div className="mini-tile" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)', letterSpacing: '0.06em' }}>{legacy ? 'PLANNED R:R' : 'PAYOFF'}</span>
          <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
            {o.avgRR != null ? `${o.avgRR}:1` : '—'}
          </span>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>{legacy ? 'target / risk' : 'avg win / avg loss'}</span>
        </div>
        <div className="mini-tile" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)', letterSpacing: '0.06em' }}>RESOLVED</span>
          <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
            {o.decided}<span style={{ fontSize: 12, color: 'var(--text-muted)' }}>/{o.signals}</span>
          </span>
          <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
            {o.open} open · {o.unscored} unscored
          </span>
        </div>
      </div>

      {/* Verdict — the sentence that stops the numbers being misread */}
      <div style={{
        display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 11px', borderRadius: 7, marginBottom: 12,
        background: `color-mix(in srgb, ${o.reliable ? (o.avgR > 0 ? 'var(--green)' : 'var(--red)') : 'var(--amber)'} 7%, transparent)`,
        border: `1px solid color-mix(in srgb, ${o.reliable ? (o.avgR > 0 ? 'var(--green)' : 'var(--red)') : 'var(--amber)'} 20%, transparent)`,
      }}>
        <AlertTriangle size={11} style={{ color: o.reliable ? (o.avgR > 0 ? 'var(--green)' : 'var(--red)') : 'var(--amber)', flexShrink: 0, marginTop: 2 }} />
        <span style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{!o.decided && o.unscored ? 'Waiting for automatic scoring.' : o.verdict}</span>
      </div>

      {/* Monthly breakdown — cards on phones. A 7-column table there pushed
          Breakeven and Total R off-screen behind a scrollbar, i.e. hid exactly
          the two columns that make the win rate interpretable. */}
      <div className="nb-md-down-only" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {data.months.map(m => {
          return (
            <div key={m.month} style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>{MONTH_LABEL(m.month)}</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{m.signals} signals</span>
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {m.winRatePct != null ? `${m.winRatePct}%` : '—'}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px', fontSize: 11, fontFamily: 'var(--font-mono)' }}>
                <span style={{ color: 'var(--text-muted)' }}>W / L / Flat</span>
                <span style={{ textAlign: 'right' }}>
                  <span style={{ color: 'var(--green)' }}>{m.wins}</span>
                  <span style={{ color: 'var(--text-muted)' }}> / </span>
                  <span style={{ color: 'var(--red)' }}>{m.losses}</span> / {m.flat ?? '—'}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>Breakeven</span>
                <span style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>
                  {m.breakevenWinRatePct != null ? `${m.breakevenWinRatePct}%` : '—'}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>Total R</span>
                <span style={{ textAlign: 'right', fontWeight: 600, color: m.totalR > 0 ? 'var(--green)' : m.totalR < 0 ? 'var(--red)' : 'var(--text-muted)' }}>
                  {m.decided > 0 ? `${m.totalR > 0 ? '+' : ''}${m.totalR}R` : '—'}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>Open / Unscored</span>
                <span style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>{m.open} / {m.unscored}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="nb-md-up" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 460 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              {['Month', 'Signals', 'W / L / Flat', 'Win %', 'Breakeven', 'Total R', 'Open / Unscored'].map((h, i) => (
                <th key={h} style={{
                  padding: '7px 10px', fontSize: 9.5, letterSpacing: '0.07em', textTransform: 'uppercase',
                  color: 'var(--text-muted)', textAlign: i === 0 ? 'left' : 'right', fontWeight: 600,
                }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.months.map(m => {
              return (
                <tr key={m.month} style={{ borderBottom: '1px solid color-mix(in srgb, var(--border) 55%, transparent)' }}>
                  <Cell style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{MONTH_LABEL(m.month)}</Cell>
                  <Cell style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>{m.signals}</Cell>
                  <Cell style={{ textAlign: 'right' }}>
                    <span style={{ color: 'var(--green)' }}>{m.wins}</span>
                    <span style={{ color: 'var(--text-muted)' }}> / </span>
                    <span style={{ color: 'var(--red)' }}>{m.losses}</span> / {m.flat ?? '—'}
                  </Cell>
                  <Cell style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {m.winRatePct != null ? `${m.winRatePct}%` : '—'}
                  </Cell>
                  <Cell style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                    {m.breakevenWinRatePct != null ? `${m.breakevenWinRatePct}%` : '—'}
                  </Cell>
                  <Cell style={{ textAlign: 'right', fontWeight: 600, color: m.totalR > 0 ? 'var(--green)' : m.totalR < 0 ? 'var(--red)' : 'var(--text-muted)' }}>
                    {m.decided > 0 ? `${m.totalR > 0 ? '+' : ''}${m.totalR}R` : '—'}
                  </Cell>
                  <Cell style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                    {m.open} / {m.unscored}
                  </Cell>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
