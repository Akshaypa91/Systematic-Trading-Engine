// src/pages/SwingStrategy.jsx
// "Fresh 52wk Breakout" swing-trade setup scanner — ADP Way, by Akshay Pagare.
// Pulls real daily candles from /api/data/candles and evaluates the rule set
// in utils/swingStrategy.js (same logic as the TradingView script). Frontend
// only — no backend changes.
import { useState, useCallback, useRef, useEffect } from 'react';
import './SwingStrategy.css';
import AppShell from '../components/AppShell';
import PriceChart from '../components/PriceChart';
import SearchBar from '../components/SearchBar';
import Toast from '../components/Toast';
import CreatorLinks from '../components/CreatorLinks';
import SwingPortfolio from '../components/SwingPortfolio';
import SwingPerformance from '../components/SwingPerformance';
import { marketAPI, swingAPI } from '../services/api';
import { evaluateSwing } from '../utils/swingStrategy';
import {
  Calculator, CheckCircle2, XCircle, RefreshCw, Target,
  ShieldAlert, TrendingUp, Clock3, ListChecks, Radar, Square,
} from 'lucide-react';
import { Card, CardHeader, Chip, Field, Input, Button, PageHeader, Badge } from '../components/ui';

const QUICK = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'SBIN', 'TATAMOTORS', 'BAJFINANCE'];

// Scan universe — NIFTY-50 constituents (edit freely; & symbols omitted as
// they need URL-encoding the candles route doesn't do).
const UNIVERSE = [
  'RELIANCE', 'HDFCBANK', 'ICICIBANK', 'INFY', 'TCS', 'ITC', 'LT', 'AXISBANK',
  'SBIN', 'BHARTIARTL', 'KOTAKBANK', 'ASIANPAINT', 'HINDUNILVR', 'BAJFINANCE',
  'MARUTI', 'TITAN', 'SUNPHARMA', 'ULTRACEMCO', 'NTPC', 'POWERGRID',
  'TATASTEEL', 'TATAMOTORS', 'WIPRO', 'HCLTECH', 'TECHM', 'ADANIENT',
  'ADANIPORTS', 'JSWSTEEL', 'NESTLEIND', 'GRASIM', 'CIPLA', 'DRREDDY',
  'APOLLOHOSP', 'BAJAJFINSV', 'BRITANNIA', 'COALINDIA', 'EICHERMOT',
  'HEROMOTOCO', 'HINDALCO', 'INDUSINDBK', 'ONGC', 'SBILIFE', 'HDFCLIFE',
  'TATACONSUM', 'BPCL', 'SHRIRAMFIN', 'BAJAJ-AUTO', 'DIVISLAB', 'UPL', 'TRENT',
];
// Coerce before the finite check — MySQL DECIMAL columns arrive as strings,
// which Number.isFinite() rejects without coercion (history showed '—').
const money = (v, d = 2) => {
  const n = Number(v);
  return v == null || v === '' || !Number.isFinite(n) ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d })}`;
};

const VERDICT = {
  BREAKOUT: { label: 'FRESH 52WK BREAKOUT', color: 'var(--green)', sub: 'All rules passed on this candle' },
  WATCHING: { label: 'WATCHING',            color: 'var(--amber)', sub: 'Trend intact — waiting for a fresh breakout' },
  NO_SETUP: { label: 'NO SETUP',            color: 'var(--red)',   sub: 'Core trend conditions not met' },
};

const fmtDate = (d) => d ? new Date(String(d).slice(0, 10)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/* Signal row — symbol + date on top, full trade levels below. Used for both
   today's scan hits and the persisted history. */
function SignalRow({ symbol, date, entry, sl, slPct, t1, t2, rr1, onClick }) {
  const lv = (label, val, color) => (
    <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
      {label} <b style={{ color, fontWeight: 700 }}>{money(val)}</b>
    </span>
  );
  return (
    <button
      className="mini-tile"
      onClick={onClick}
      style={{
        flexDirection: 'column', alignItems: 'stretch', gap: 7,
        cursor: 'pointer', width: '100%', textAlign: 'left', fontFamily: 'inherit',
        borderColor: 'color-mix(in srgb, var(--green) 30%, var(--border))',
      }}
    >
      <span className="ui-between ui-wrap" style={{ gap: 8, rowGap: 4 }}>
        <span className="ui-hstack ui-wrap" style={{ gap: 8, rowGap: 4, minWidth: 0 }}>
          <span className="sym" style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis' }}>{symbol}</span>
          <Badge tone="buy">FRESH BREAKOUT</Badge>
        </span>
        <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap', marginLeft: 'auto' }}>{fmtDate(date)}</span>
      </span>
      <span className="ui-hstack ui-wrap" style={{ gap: 12, rowGap: 4 }}>
        {lv('Entry', entry, 'var(--cyan)')}
        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
          SL <b style={{ color: 'var(--red)', fontWeight: 700 }}>{money(sl)}</b> (−{Number(slPct).toFixed(1)}%)
        </span>
        {lv('T1', t1, 'var(--green)')}
        {lv('T2', t2, 'var(--green)')}
        <span className="mono" style={{ fontSize: 10.5, color: Number(rr1) >= 1.5 ? 'var(--green)' : 'var(--text-muted)', marginLeft: 'auto', whiteSpace: 'nowrap' }}>
          R:R {Number(rr1).toFixed(2)}:1
        </span>
      </span>
    </button>
  );
}

function LevelRow({ label, value, sub, color }) {
  return (
    <div className="ui-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
      <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ textAlign: 'right' }}>
        <span className="mono" style={{ fontSize: 12.5, fontWeight: 700, color: color || 'var(--text-primary)' }}>{value}</span>
        {sub && <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 6 }}>{sub}</span>}
      </span>
    </div>
  );
}

export default function SwingStrategy() {
  const [symbol, setSymbol] = useState('');
  const [tab, setTab] = useState('Market Scanner');
  const [capital, setCapital] = useState(200000);
  const [riskPct, setRiskPct] = useState(1.0);
  const [series, setSeries] = useState(null);
  const requestId = useRef(0);
  const capitalOk = Number.isFinite(capital) && capital >= 10000;
  const riskOk = riskPct >= 0.25 && riskPct <= 5;
  const validSizing = capitalOk && riskOk;
  const controls = useRef(null);
  const report = series && validSizing ? evaluateSwing(series, { capital, riskPct }) : null;
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Universe scan state
  const [scan, setScan] = useState(null); // { running, done, total, hits: [], at }
  const cancelRef = useRef(false);

  // Persisted signal history (server, deduped per day+symbol)
  const [history, setHistory] = useState([]);
  const loadHistory = useCallback(() => {
    swingAPI.history(200)
      .then(r => setHistory(r.data?.signals || []))
      .catch(() => {}); // older backend — hide the section
  }, []);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  // Preferred path: server-side scan (covers every backend-supported symbol,
  // survives page reloads, one shared cache). Falls back to the in-browser
  // sweep below when the backend doesn't have /api/swing yet.
  const sleep = (ms) => new Promise(res => setTimeout(res, ms));

  // Poll the server scan until it finishes. Tolerates transient 5xx blips
  // (Render cold starts / restarts) instead of aborting the whole watch.
  const pollScan = useCallback(async ({ announce = true } = {}) => {
    let misses = 0;
    for (;;) {
      if (cancelRef.current) { setScan(s => s && { ...s, running: false, stopped: true }); return; }
      let st;
      try {
        st = (await swingAPI.state()).data;
        misses = 0;
      } catch {
        misses += 1;
        if (misses >= 8) { setScan(null); setToast({ msg: 'Lost contact with the backend — it may be restarting. Re-scan in a minute.', type: 'error' }); return; }
        await sleep(4000);
        continue;
      }
      const hits = (st.hits || []).map(h => ({ ...h }));
      if (st.running) {
        setScan({ running: true, done: st.done, total: st.total || 0, hits, at: null, server: true });
        // Show early candidates and completion promptly without polling faster
        // throughout a long scan.
        const elapsed = Date.now() - Date.parse(st.startedAt);
        const nearEnd = st.total > 0 && st.total - st.done < 30;
        await sleep(elapsed < 5000 || nearEnd ? 900 : 2500);
      } else {
        setScan({ running: false, done: st.done ?? st.total, total: st.total, errors: st.errors, error: st.error, hits, at: st.finishedAt ? new Date(st.finishedAt) : new Date(), server: true, universe: st.universe, startedAt: st.startedAt });
        if (announce && !st.error && !st.errors) {
          setToast({ msg: hits.length ? `${hits.length} fresh breakout${hits.length > 1 ? 's' : ''} found` : 'No matches in this scan', type: hits.length ? 'success' : 'info' });
        }
        loadHistory(); // scan results are persisted server-side
        return;
      }
    }
  }, [loadHistory]);

  const runServerScan = useCallback(async () => {
    cancelRef.current = false;
    try {
      const started = await swingAPI.run();
      if (started.data?.error) {
        setToast({ msg: started.data.error, type: 'error' });
        return;
      }
    } catch (e) {
      // POST failed (502 during deploy/cold start?). If a scan is already
      // running server-side, just attach to it instead of erroring out.
      const st = await swingAPI.state().then(r => r.data).catch(() => null);
      if (!st?.running) throw e;
    }
    setScan({ running: true, done: 0, total: 0, hits: [], at: null, server: true });
    await pollScan();
  }, [pollScan]);

  // On mount: if a server scan is already running (started earlier, page was
  // reloaded, or another device kicked it off), resume watching it; if a
  // finished scan is cached, show its results.
  useEffect(() => {
    let alive = true;
    swingAPI.state().then(r => {
      if (!alive) return;
      const st = r.data;
      if (st?.running) {
        cancelRef.current = false;
        setScan({ running: true, done: st.done, total: st.total || 0, hits: st.hits || [], at: null, server: true });
        pollScan({ announce: false });
      } else if (st?.finishedAt) {
        setScan({
          running: false, done: st.done ?? st.total, total: st.total, errors: st.errors, error: st.error,
          hits: st.hits || [], at: new Date(st.finishedAt), server: true, universe: st.universe, startedAt: st.startedAt,
        });
      }
    }).catch(() => {}); // older backend / asleep — ignore
    return () => { alive = false; cancelRef.current = true; };
  }, [pollScan]);

  const runClientScan = useCallback(async () => {
    cancelRef.current = false;
    setScan({ running: true, done: 0, total: UNIVERSE.length, hits: [], at: null });
    const hits = [];
    let done = 0, errors = 0;
    for (const sym of UNIVERSE) {
      if (cancelRef.current) break;
      try {
        const r = await marketAPI.getCandles(sym, { interval: 'day', days: 420 });
        if (!r.data?.candles?.length) errors++;
        const rep = evaluateSwing(r.data?.candles || [], { capital, riskPct });
        // STRICT: only report when every rule passes — no partial tiers.
        if (rep.ok && rep.verdict === 'BREAKOUT') {
          hits.push({
            symbol: sym,
            verdict: 'BREAKOUT',
            signalDate: String(r.data.candles.at(-1).t).slice(0, 10),
            close: rep.close,
            entry: rep.levels.entry,
            sl: rep.levels.sl,
            slPct: rep.levels.slPct,
            t1: rep.levels.t1,
            t2: rep.levels.t2,
            rr1: rep.levels.rr1,
          });
        }
      } catch { errors++; }
      done++;
      setScan(s => s && ({ ...s, done: s.done + 1, hits: [...hits] }));
      await new Promise(res => setTimeout(res, 120)); // be gentle on the API
    }
    hits.sort((a, b) => b.rr1 - a.rr1);
    setScan({ running: false, done, errors, stopped: cancelRef.current, total: UNIVERSE.length, hits, at: new Date() });
    if (cancelRef.current || errors) return;
    setToast({ msg: hits.length ? `${hits.length} fresh breakout${hits.length > 1 ? 's' : ''} found` : 'No matches in this scan', type: hits.length ? 'success' : 'info' });
  }, [capital, riskPct]);

  // Dispatcher: server scan first, in-browser sweep as fallback.
  const runScan = useCallback(async () => {
    try {
      await runServerScan();
    } catch (e) {
      if (e.response?.status === 404) runClientScan();
      else if (!e.response || e.response.status >= 500) {
        setToast({ msg: 'Backend is waking up or redeploying — try again in ~1 minute.', type: 'error' });
      } else {
        setToast({ msg: e.response?.data?.error || 'Scan failed', type: 'error' });
      }
    }
  }, [runServerScan, runClientScan]);

  const analyze = useCallback(async (symRaw) => {
    const sym = String(symRaw || '').toUpperCase().trim();
    if (!sym || sym.includes(' ')) { setToast({ msg: 'Enter a valid NSE symbol', type: 'error' }); return; }
    const id = ++requestId.current;
    setLoading(true); setSeries(null); setSymbol(sym);
    try {
      const r = await marketAPI.getCandles(sym, { interval: 'day', days: 420 });
      if (requestId.current !== id) return;
      const candles = r.data?.candles || [];
      const rep = evaluateSwing(candles, { capital, riskPct });
      if (!rep.ok) {
        setToast({ msg: rep.reason, type: 'error' });
      } else {
        setSeries(candles);
        const v = VERDICT[rep.verdict];
        setToast({ msg: `${sym}: ${v.label}`, type: rep.verdict === 'BREAKOUT' ? 'success' : 'info' });
      }
    } catch (e) {
      if (requestId.current !== id) return;
      setToast({ msg: e.response?.data?.error || 'Could not load candles — connect Upstox for chart data', type: 'error' });
    } finally { if (requestId.current === id) setLoading(false); }
  }, [capital, riskPct]);

  function inspectSignal(ticker) {
    setTab('Market Scanner');
    controls.current?.scrollIntoView({ block: 'start' });
    analyze(ticker);
  }

  const v = report ? VERDICT[report.verdict] : null;
  const L = report?.levels;

  return (
    <AppShell>
      <main className="page-content swing-desk" style={{ maxWidth: 1280 }}>
        <PageHeader
          title="Swing Setup"
          subtitle="52-week breakout · NSE equities · Daily candles"
          style={{ marginBottom: 16, alignItems: 'center' }}
          action={<span className="swing-credit">ADP Way · Akshay Pagare</span>}
        />

        <nav className="swing-tabs" aria-label="Swing views">
          {['Market Scanner','Swing Performance','Portfolio Simulator'].map(name =>
            <button key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}
        </nav>
        {tab === 'Portfolio Simulator' && <SwingPortfolio key={scan?.at?.getTime() || 0} />}
        {tab === 'Market Scanner' && <>
        <div className="swing-tools dash-section" ref={controls}>
          <Card padding={16}>
            <h2><Radar size={17} /> Check a symbol</h2>
            <SearchBar onSearch={analyze} loading={loading} maxWidth="100%" placeholder="Symbol or company" />
            <div className="swing-shortcuts">
              {QUICK.map(s => (
                <Chip key={s} active={symbol === s} onClick={() => analyze(s)}>{s}</Chip>
              ))}
            </div>
          </Card>
          <Card padding={16}>
            <h2><Calculator size={17} /> Position sizing</h2>
            <div className="swing-fields">
              <Field label="Capital (₹)">
                <Input type="number" min="10000" value={capital} aria-invalid={!capitalOk}
                  onChange={e => setCapital(e.target.value === '' ? '' : +e.target.value)} />
              </Field>
              <Field label="Risk per trade (%)">
                <Input type="number" step="0.25" min="0.25" max="5" value={riskPct} aria-invalid={!riskOk}
                  onChange={e => setRiskPct(e.target.value === '' ? '' : +e.target.value)} />
              </Field>
            </div>
            <div className="swing-budget" role="status">
              {validSizing ? <>Risk budget <strong>{money(capital * (riskPct / 100))}</strong></>
                : <span>Enter at least ₹10,000 and risk between 0.25% and 5%.</span>}
            </div>
          </Card>
        </div>
        <details className="swing-rules">
          <summary><ListChecks size={16} /> Breakout rules and targets</summary>
          <p>The latest close must reach the prior high over up to 252 sessions after a close below it.
            The 50-day and 200-day averages must be rising, with the close above both and the 50-day average above the 200-day average.</p>
          <p>Other checks include price above ₹50, volume above twice its 50-day average, a gain above 0.5%, turnover above ₹2 crore and ATR between 1.5% and 5% of price.
            Targets sit 1.5 and 3 ATR above entry. The stop distance determines the reward-to-risk ratio.</p>
        </details>

        {/* Results */}
        {report && (
          <section aria-label="Symbol analysis">
            <div className="swing-summary">
              <strong>{symbol} · {report.checks.filter(c => c.pass).length} of {report.checks.length} rules passed</strong>
              <Button size="sm" onClick={() => { setSeries(null); setSymbol(''); }}>Close analysis</Button>
            </div>
            <div className="swing-result-grid dash-section">
              {/* Checklist */}
              <Card className="fade-up">
                <CardHeader
                  style={{ flexWrap: 'wrap', rowGap: 8 }}
                  title={`${symbol} — condition checklist`}
                  sub={`${fmtDate(series.at(-1).t)} · Close ${money(report.close)} · ATR(14) ${money(report.atr)} (${(report.atrPct * 100).toFixed(2)}%)`}
                  action={
                    <span className="mono" style={{
                      fontSize: 11, fontWeight: 700, padding: '5px 12px', borderRadius: 8,
                      background: `color-mix(in srgb, ${v.color} 10%, transparent)`,
                      border: `1px solid color-mix(in srgb, ${v.color} 32%, transparent)`,
                      color: v.color, whiteSpace: 'nowrap',
                    }}>{v.label}</span>
                  }
                />
                <p className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 12 }}>{v.sub}</p>
                <div className="ui-vstack" style={{ gap: 6 }}>
                  {report.checks.map(c => (
                    <div key={c.key} className="mini-tile" style={{ gap: 10, flexWrap: 'wrap', rowGap: 4 }}>
                      <span className="ui-hstack" style={{ gap: 9, minWidth: 0 }}>
                        {c.pass
                          ? <CheckCircle2 aria-label="Passed" role="img" size={14} style={{ color: 'var(--green)', flexShrink: 0 }} />
                          : <XCircle aria-label="Failed" role="img" size={14} style={{ color: 'var(--red)', flexShrink: 0 }} />}
                        <span style={{ fontSize: 12.5, color: c.pass ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{c.label}</span>
                      </span>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', textAlign: 'right', marginLeft: 'auto', minWidth: 0, overflowWrap: 'anywhere' }}>{c.detail}</span>
                    </div>
                  ))}
                </div>
              </Card>

              {/* Trade plan */}
              <Card className="fade-up stagger-1">
                <CardHeader title={report.verdict === 'BREAKOUT' ? 'Trade plan' : 'Hypothetical levels'} sub={`${money(L.risk)} at stop · ${money(L.budget)} budget`} action={<Target size={13} style={{ color: 'var(--text-muted)' }} />} />
                <LevelRow label="Entry"            value={money(L.entry)} color="var(--cyan)" />
                <LevelRow label="Stop loss"        value={money(L.sl)} sub={`−${L.slPct.toFixed(1)}%`} color="var(--red)" />
                <LevelRow label="T1 · sell 50%"    value={money(L.t1)} sub={`R:R ${L.rr1.toFixed(2)}:1`} color="var(--green)" />
                <LevelRow label="T2 · sell 50%"    value={money(L.t2)} sub={`R:R ${L.rr2.toFixed(2)}:1`} color="var(--green)" />
                <LevelRow label="Quantity"         value={`${L.qty} shares`} sub={`${L.qtyHalf} + ${L.qty - L.qtyHalf}`} color="var(--purple)" />
                <LevelRow
                  label="SL width"
                  value={`${L.slPct.toFixed(1)}% ${L.slPct <= 8 ? 'Good' : L.slPct <= 12 ? 'OK' : 'Wide — skip'}`}
                  color={L.slPct <= 8 ? 'var(--green)' : L.slPct <= 12 ? 'var(--amber)' : 'var(--red)'}
                />
                <div className="ui-vstack" style={{ gap: 8, marginTop: 14 }}>
                  <div className="ui-hstack" style={{ gap: 8 }}>
                    <TrendingUp size={12} style={{ color: report.exits.trailExit ? 'var(--red)' : 'var(--text-muted)', flexShrink: 0 }} />
                    <span className="mono" style={{ fontSize: 10.5, color: report.exits.trailExit ? 'var(--red)' : 'var(--text-muted)' }}>
                      Trail exit: 2 closes below 10-EMA ({money(report.exits.ema10)}){report.exits.trailExit ? ' — TRIGGERED' : ''}
                    </span>
                  </div>
                  <div className="ui-hstack" style={{ gap: 8 }}>
                    <Clock3 size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Time stop: exit after 15 sessions without progress</span>
                  </div>
                </div>
              </Card>
            </div>

            {/* Chart with the levels in context */}
            <div className="dash-section">
              <PriceChart symbol={symbol} height={340} />
            </div>
          </section>
        )}

        {/* ── Universe scan: today's signals ── */}
        <Card className="dash-section">
          <CardHeader
            style={{ flexWrap: 'wrap', marginBottom: scan ? 14 : 0 }}
            title="Market scan"
            sub={scan && !scan.running
              ? `${scan.done} of ${scan.total} processed${scan.startedAt ? ' in ' + ((scan.at - Date.parse(scan.startedAt)) / 1000).toFixed(1) + 's' : ''} · ${scan.hits.length} matches · select a symbol to check its latest candle`
              : scan?.running ? 'Checking daily candles' : 'Find fresh breakouts across NSE equities. Requires Upstox and may take a few minutes.'}
            action={
              scan?.running ? (
                <Button variant="red" size="sm" icon={Square} onClick={() => { cancelRef.current = true; }}>
                  {scan.server ? 'Stop watching' : 'Stop scan'}
                </Button>
              ) : (
                <Button variant="primary" icon={Radar} onClick={runScan}>
                  {scan ? 'Re-scan' : 'Scan for signals'}
                </Button>
              )
            }
          />

          {scan?.running && (
            <div style={{ marginBottom: 14 }}>
              <div className="ui-between" style={{ marginBottom: 6 }}>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  {scan.total ? `${scan.done.toLocaleString('en-IN')} / ${scan.total.toLocaleString('en-IN')} checked` : 'Loading NSE symbols…'}
                </span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                  {scan.hits.length} candidate{scan.hits.length !== 1 ? 's' : ''} so far
                </span>
              </div>
              <div className="meter">
                <span style={{ width: `${(scan.done / (scan.total || 1)) * 100}%`, background: 'var(--cyan)' }} />
              </div>
            </div>
          )}

          {scan && !scan.running && (
            <div className="research-hint" role="status">
              {scan.error ? 'Scan failed. Results may be incomplete.'
                : scan.stopped ? 'Stopped watching. Results are partial.'
                : scan.errors ? `Partial results · ${scan.errors} histories unavailable`
                : !scan.hits.length ? 'No matches in this scan.' : null}
            </div>
          )}

          {scan?.hits.length > 0 && (
            <div className="ui-vstack" style={{ gap: 6 }}>
              {scan.hits.map(h => (
                <SignalRow
                  key={h.symbol}
                  symbol={h.symbol}
                  date={h.signalDate}
                  entry={h.entry} sl={h.sl} slPct={h.slPct} t1={h.t1} t2={h.t2} rr1={h.rr1}
                  onClick={() => inspectSignal(h.symbol)}
                />
              ))}
              {scan.at && (
                <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-dim)', textAlign: 'right', marginTop: 4 }}>
                  Scan updated {scan.at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })} IST
                </span>
              )}
            </div>
          )}
        </Card>

        {/* ── Did it work? Monthly scorecard sits between the signals and the
            history, so the numbers are read before the next trade is taken. ── */}
        </>}
        {tab === 'Swing Performance' && <>
        <SwingPerformance key={scan?.at?.getTime() || 0} />

        {/* ── Signal history (persisted server-side, deduped per day) ── */}
        {history.length > 0 && (
          <Card className="dash-section">
            <CardHeader
              title="Signal history"
              sub={`${history.length} signal${history.length !== 1 ? 's' : ''} recorded · every scan saves new breakouts with their date`}
              action={<Clock3 size={13} style={{ color: 'var(--text-muted)' }} />}
            />
            <div className="ui-vstack" style={{ gap: 14, maxHeight: 560, overflowY: 'auto' }} >
              {Object.entries(
                history.reduce((g, s) => {
                  const d = String(s.signal_date).slice(0, 10);
                  (g[d] = g[d] || []).push(s);
                  return g;
                }, {})
              ).map(([date, rows]) => (
                <div key={date} className="ui-vstack" style={{ gap: 6, flexShrink: 0 }}>
                  <div className="section-label" style={{ paddingBottom: 2, borderBottom: '1px solid var(--border)' }}>
                    {fmtDate(date)} · {rows.length} signal{rows.length !== 1 ? 's' : ''}
                  </div>
                  {rows.map(s => (
                    <SignalRow
                      key={`${date}-${s.symbol}`}
                      symbol={s.symbol}
                      date={date}
                      entry={s.entry} sl={s.sl} slPct={s.sl_pct} t1={s.t1} t2={s.t2} rr1={s.rr1}
                      onClick={() => inspectSignal(s.symbol)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </Card>
        )}

        </>}
        {/* Disclaimer */}
        <div className="ui-hstack" style={{ gap: 8, marginTop: 8 }}>
          <ShieldAlert size={12} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
          <p className="mono" style={{ fontSize: 10, color: 'var(--text-dim)', lineHeight: 1.6 }}>
            Educational tool — ADP Way rule-based screening by Akshay Pagare, not investment advice. Markets carry risk; do your own research.
          </p>
          <CreatorLinks compact style={{ flexShrink: 0 }} />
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
