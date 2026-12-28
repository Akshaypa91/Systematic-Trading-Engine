// src/pages/Backtest.jsx — v2 analytics workspace on the ui/ design system.
// Config rail (left) · equity curve, KPI metrics, detailed stats, monthly
// P&L heatmap and sortable trade log (right). Data flow unchanged.
import { useState, useEffect } from 'react';
import DeskHeader from '../components/DeskHeader';
import HistoryPreview from '../components/HistoryPreview';
import { runParameters } from '../utils/research.mjs';
import AppShell from '../components/AppShell';
import { useSearchParams } from 'react-router-dom';
import { backtestAPI } from '../services/api';
import EquityChart from '../components/EquityChart';
import TradesTable from '../components/TradesTable';
import MonthlyReturns from '../components/MonthlyReturns';
import SymbolInput from '../components/SymbolInput';
import Toast from '../components/Toast';
import {
  Button, Card, CardHeader, Field, Input, Select, Metric, Badge,

} from '../components/ui';
import { Play, TrendingUp, Activity, BarChart2, Shield, Clock, CalendarDays } from 'lucide-react';
import { inr, pct } from '../utils/format';

const STRATEGIES = ['TREND_FOLLOWING', 'AGGREGATED', 'RSI', 'MA_CROSSOVER', 'MEAN_REVERSION'];

function StatRow({ label, value, color }) {
  return (
    <div className="ui-between" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
      <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{label}</span>
      <span className="mono" style={{ fontSize: 11.5, fontWeight: 600, color: color || 'var(--text-primary)' }}>{value}</span>
    </div>
  );
}

const today = new Date(Date.now()+19800000).toISOString().slice(0,10);
function yearsBack(n) {
  const d = new Date(today);
  d.setUTCFullYear(d.getUTCFullYear()-n);
  return d.toISOString().slice(0,10);
}

function savedRun(row) {
  const parameters = typeof row.parameters==='string' ? JSON.parse(row.parameters) : row.parameters || {};
  const summary={};
  for(const [key,value] of Object.entries(row)) {
    const name=key.replace(/_([a-z])/g,(_,ch)=>ch.toUpperCase());
    summary[name]=name.endsWith('Date') ? String(value).slice(0,10) :
      value!=null && typeof value!=='object' && Number.isFinite(+value) ? Number(value) : value;
  }
  summary.avgWinPct=summary.avgProfitPct;
  return {summary,parameters,equityCurve:parameters.equityCurveSample||[]};
}

export default function Backtest() {
  const [searchParams] = useSearchParams();
  const initSymbol = searchParams.get('symbol') || 'RELIANCE';
  const [form, setForm] = useState({
    symbol: initSymbol, strategy: 'AGGREGATED',
    startDate: yearsBack(2), endDate: today,
    initialCapital: 1000000, stopLossPct: 2, takeProfitPct: 4, riskPerTrade: 2,
  });
  const [result,  setResult]  = useState(null);
  const [trades,  setTrades]  = useState([]);
  const [loading, setLoading] = useState(false);
  const [runs,    setRuns]    = useState([]);
  const [toast,   setToast]   = useState(null);

  useEffect(() => {
    backtestAPI.getRuns(undefined, 10).then(r => setRuns(r.data.data || [])).catch(() => {});
  }, []);

  async function run(e) {
    e.preventDefault();
    setLoading(true);
    try {
      const parameters = runParameters(form);
      const res = await backtestAPI.run(parameters);
      const { summary, trades: t, equityCurveSample } = res.data;
      setResult({ summary, parameters, equityCurve: equityCurveSample });
      setTrades(t || []);
      backtestAPI.getRuns(undefined, 10).then(r => setRuns(r.data.data || [])).catch(() => {});
      setToast({ message: `Backtest complete — ${t?.length} trades`, type: 'success' });
    } catch (err) {
      setToast({ message: err.response?.data?.error || 'Failed', type: 'error' });
    } finally { setLoading(false); }
  }

  async function loadRun(row) {
    const runId=row.id;
    setLoading(true);
    try {
      const r = await backtestAPI.getTrades(runId);
      setResult(savedRun(row));
      setTrades(r.data.data || []);
      setToast({ message: `Loaded run #${runId} trades`, type: 'info' });
    } catch (_err) {
      setToast({ message: 'Could not load trades for this run', type: 'error' });
    } finally {setLoading(false)}
  }

  const s = result?.summary;

  const FIELDS = [
    ['Symbol',          'symbol',         'text'],
    ['Strategy',        'strategy',       'select', STRATEGIES],
    ['Start Date',      'startDate',      'date'],
    ['End Date',        'endDate',        'date'],
    ['Initial Capital', 'initialCapital', 'number'],
    ['Stop Loss %',     'stopLossPct',    'number'],
    ['Take Profit %',   'takeProfitPct',  'number'],
    ['Risk/Trade %',    'riskPerTrade',   'number'],
  ];

  return (
    <AppShell>
      <main className="page-content" style={{ maxWidth: 1500 }}>
        <DeskHeader icon={Clock}
          title="Strategy backtest"
          subtitle="Historical strategy simulation · NSE India"
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 30%) minmax(0, 1fr)', gap: 16, alignItems: 'start' }} className="bt-layout">
          {/* ── Left rail: config + history ── */}
          <div className="ui-vstack" style={{ gap: 16 }}>
            <Card>
              <CardHeader title="Configuration" />
              <div className="order-tabs bt-period">
                {[2,3,5].map(n=><button key={n} aria-pressed={form.startDate===yearsBack(n)&&form.endDate===today}
                  onClick={()=>setForm({...form,startDate:yearsBack(n),endDate:today})}>{n} years</button>)}
              </div>
              <form onSubmit={run} className="bt-form">
                {FIELDS.map(([label, key, type, opts]) => (
                  <Field key={key} label={label}>
                    {key === 'symbol' ? (
                      <SymbolInput
                        value={form.symbol}
                        onChange={(sym) => setForm(p => ({ ...p, symbol: sym }))}
                      />
                    ) : type === 'select' ? (
                      <Select value={form[key]} onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))}>
                        {opts.map(o => <option key={o}>{o}</option>)}
                      </Select>
                    ) : (
                      <Input
                        type={type}
                        required
                        min={type==='number'?'0.01':undefined}
                        max={type==='date'?today:key==='initialCapital'?undefined:100}
                        step={type === 'number' ? '0.01' : undefined}
                        value={form[key]}
                        onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))}
                      />
                    )}
                  </Field>
                ))}
                {form.startDate>=form.endDate && <span role="alert">Choose an end date after the start date.</span>}
                <Button disabled={!form.symbol.trim()||form.startDate>=form.endDate} type="submit"  variant="primary" icon={Play} loading={loading} style={{ justifyContent: 'center', marginTop: 4 }}>
                  {loading ? 'Running…' : 'Run Backtest'}
                </Button>
              </form>
            </Card>

            {runs.length > 0 && (
              <Card>
                <CardHeader title="History" sub="Saved runs" action={<Clock size={13} style={{ color: 'var(--text-muted)' }} />} />
                <div className="ui-vstack" style={{ gap: 8 }}>
                  {runs.map((r, i) => (
                    <button
                      key={r.id || i}
                      disabled={loading} onClick={() => loadRun(r)}
                      className="mini-tile"
                      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, cursor: 'pointer', width: '100%', textAlign: 'left', fontFamily: 'inherit' }}
                    >
                      <div className="ui-between">
                        <span className="sym">{r.symbol}</span>
                        <span className="num" style={{ fontSize: 11.5, fontWeight: 700, color: Number(r.total_return_pct) >= 0 ? 'var(--green)' : 'var(--red)' }}>
                          {pct(r.total_return_pct, { decimals: 1 })}
                        </span>
                      </div>
                      <div className="ui-between">
                        <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>{r.strategy}</span>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          {new Date(r.created_at).toLocaleDateString('en-IN')}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </Card>
            )}
          </div>

          {/* ── Right: results ── */}
          <div className="ui-vstack" style={{ gap: 16 }}>
            {loading ? <div className="card book-empty" role="status">Loading results…</div> :
              !s ? <HistoryPreview key={form.symbol} {...form}/> :
              <Card>
                <CardHeader title={s.symbol+' · '+s.strategy.replaceAll('_',' ')}
                  sub={s.startDate+' to '+s.endDate+' · '+inr(s.initialCapital)+' initial'}
                  action={<Button onClick={()=>{setResult(null);setTrades([])}}>Price preview</Button>}/>
                {result.equityCurve.length ? <>
                  <Badge>Equity curve</Badge>
                  <EquityChart data={result.equityCurve} initialCapital={s.initialCapital} height={245}/>
                </> : <p className="research-hint">This saved run has no equity samples.</p>}
              </Card>}

            {!loading && s && (
              <div className="fade-in" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
                <Metric label="Total Return" icon={TrendingUp}
                  value={pct(s.totalReturnPct)}
                  sub={`Final ${inr(s.finalCapital)}`}
                  color={s.totalReturnPct >= 0 ? 'green' : 'red'} />
                <Metric label="Win Rate" icon={Activity}
                  value={`${s.winRatePct?.toFixed(1)}%`}
                  sub={`${s.winningTrades}W / ${s.losingTrades}L`}
                  color="cyan" />
                <Metric label="Sharpe" icon={BarChart2}
                  value={s.sharpeRatio?.toFixed(3) ?? '—'}
                  sub="Risk-adjusted return"
                  color={s.sharpeRatio >= 1 ? 'green' : 'amber'} />
                <Metric label="Max Drawdown" icon={Shield}
                  value={`${s.maxDrawdownPct?.toFixed(2)}%`}
                  sub={`Profit factor ${s.profitFactor?.toFixed(2) ?? '—'}`}
                  color="red" />
              </div>
            )}

            {!loading && s && (
              <div className="fade-in" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
                <Card>
                  <CardHeader title="Performance" />
                  <StatRow label="Initial Capital" value={inr(s.initialCapital)} />
                  <StatRow label="Final Capital"   value={inr(s.finalCapital)} color={s.totalReturnPct >= 0 ? 'var(--green)' : 'var(--red)'} />
                  <StatRow label="Ann. Return"     value={pct(s.annualisedReturnPct)} />
                  <StatRow label="Profit Factor"   value={s.profitFactor?.toFixed(2) ?? '—'} />
                  <StatRow label="Avg Win"         value={pct(s.avgWinPct)}  color="var(--green)" />
                  <StatRow label="Avg Loss"        value={pct(s.avgLossPct)} color="var(--red)" />
                </Card>
                <Card>
                  <CardHeader title="Trade Stats" />
                  <StatRow label="Total Trades"   value={s.totalTrades} />
                  <StatRow label="Winning Trades" value={s.winningTrades} color="var(--green)" />
                  <StatRow label="Losing Trades"  value={s.losingTrades}  color="var(--red)" />
                  <StatRow label="Win Rate"       value={`${s.winRatePct?.toFixed(1)}%`} />
                  <StatRow label="Period"         value={`${s.startDate} → ${s.endDate}`} />
                </Card>
                <Card>
                  <CardHeader title="Risk Metrics" />
                  <StatRow label="Sharpe Ratio" value={s.sharpeRatio?.toFixed(4) ?? '—'} />
                  <StatRow label="Max Drawdown" value={`${s.maxDrawdownPct?.toFixed(2)}%`} color="var(--red)" />
                  <StatRow label="Stop Loss"    value={pct(result.parameters.stopLossPct == null ? null : result.parameters.stopLossPct*100,{sign:false})} />
                  <StatRow label="Take Profit"  value={pct(result.parameters.takeProfitPct == null ? null : result.parameters.takeProfitPct*100,{sign:false})} />
                  <StatRow label="Risk/Trade"   value={pct(result.parameters.riskPerTrade == null ? null : result.parameters.riskPerTrade*100,{sign:false})} />
                </Card>
              </div>
            )}

            {!loading && trades.length > 0 && (
              <Card className="fade-in">
                <CardHeader
                  title="Monthly P&L"
                  sub="Aggregated from the trade log by exit month"
                  action={<CalendarDays size={13} style={{ color: 'var(--text-muted)' }} />}
                />
                <MonthlyReturns trades={trades} initialCapital={s?.initialCapital ?? form.initialCapital} />
              </Card>
            )}

            {!loading && trades.length > 0 && (
              <Card className="fade-in">
                <CardHeader title="Trade Log" sub={`${trades.length} executed trades · click headers to sort`} />
                <TradesTable trades={trades} loading={loading} />
              </Card>
            )}

          </div>
        </div>
      </main>

      {toast && (
        <div className="fixed bottom-6 right-6 z-50">
          <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
        </div>
      )}
    </AppShell>
  );
}
