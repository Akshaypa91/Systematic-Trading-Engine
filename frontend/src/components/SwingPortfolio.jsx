import { useEffect, useMemo, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import { ChartNoAxesCombined, Database, RefreshCw } from 'lucide-react';
import { replayReport } from '../utils/replayReport';
import { marketAPI, swingAPI } from '../services/api';
import { completedDate, feeModels, prepare, simulate, variants } from '../utils/swingPortfolio';

const modes = {
  reset: [
    'Fresh monthly',
    'Start each month with fresh capital. Sell at the last available close of each completed month.',
  ],
  compound: ['Compound', 'Invest once. Carry positions, profits and losses into the next month.'],
  add: ['Monthly addition', 'Add the same amount each month and carry the existing portfolio forward.'],
};
const money = (n) => (n == null ? '—' : n.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }));
const tone = (n) => (n > 0 ? 'var(--green)' : n < 0 ? 'var(--red)' : 'var(--text-primary)');
const cache = new Map();
async function candles(symbol, through, source) {
  const hit = cache.get(symbol);
  if (hit?.through === through && hit.source === source && hit.expires > Date.now()) return hit;
  let bars;
  try {
    if (source === 'api') {
      bars = (await swingAPI.simulationBars(symbol)).data.candles;
    } else if (source === 'local') {
      const response = await fetch('/__replay/history/' + encodeURIComponent(symbol), {
        credentials: 'omit',
        headers: { 'X-Local-Replay': '1' },
      });
      if (response.ok) bars = (await response.json()).candles;
    }
  } catch {
    /* Fall back to the available daily history. */
  }
  if (!bars?.length) {
    const { data } = await marketAPI.getCandles(encodeURIComponent(symbol), { interval: 'day', days: 400 });
    if (data.source === 'UPSTOX') bars = data.candles;
    source = 'limited';
  }
  if (!bars?.length) return { bars: [], source: 'none' };
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  const entry = { through, bars, source, expires: Date.now() + 3600000 };
  cache.set(symbol, entry);
  return entry;
}

function useReplay() {
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [input, setInput] = useState(null);
  const [status, setStatus] = useState('Loading signal history…');
  useEffect(() => {
    let cancelled = false,
      timer;
    async function load() {
      setLoading(true);
      try {
        const through = completedDate();
        const { data } = await swingAPI.history(500);
        const signals = data.signals
          .map((row) => ({
            symbol: row.symbol,
            date: new Date(Date.parse(row.signal_date) + 330 * 60000).toISOString().slice(0, 10),
          }))
          .filter((s) => s.date <= through);
        if (cancelled) return;
        const source = data.replayHistory
          ? 'api'
          : import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
            ? 'local'
            : 'limited';
        const sources = new Set();
        const symbols = [...new Set(signals.map((s) => s.symbol))];
        const queue = symbols.values(),
          series = new Map();
        async function worker() {
          for (const symbol of queue) {
            if (cancelled) return;
            const cached = cache.get(symbol);
            const entry = await candles(symbol, through, source).catch(() => ({ bars: [], source: 'none' }));
            const bars = entry.bars;
            sources.add(entry.source);
            if (cancelled) return;
            series.set(symbol, bars);
            if (!bars.length || cached?.bars !== bars) {
              setStatus('Checking daily candles · ' + series.size + ' / ' + symbols.length);
              await new Promise((resolve) => setTimeout(resolve, 550));
            }
          }
        }
        await Promise.all([worker(), worker(), worker()]);
        if (cancelled) return;
        const replay = prepare(signals, series, through);
        for (const p of replay.plans) if (p.missing) cache.delete(p.symbol);
        setInput({ ...replay, sources, limited: source === 'limited', capped: data.signals.length === 500 });
        setStatus('');
      } catch {
        if (!cancelled) setStatus('Could not refresh history. Retrying automatically.');
      }
      if (!cancelled) {
        setLoading(false);
        timer = setTimeout(load, 300000);
      }
    }
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [revision]);
  return { input, status, loading, retry: () => setRevision((n) => n + 1) };
}

function Confirmations({ plan }) {
  const v = plan.votes;
  if (!v) return <small>{plan.reason}</small>;
  return (
    <>
      <p>
        {v.date} · {v.count} of 3 checks passed{plan.confirmed ? ' · Setup confirmed' : ' · Last check'}
      </p>
      <div className="sim-votes">
        {[
          ['NR7', v.narrow, money(v.range) + ' range vs ' + money(v.priorMin) + ' prior six-day minimum'],
          [
            'Low-volume pullback',
            v.pullback,
            money(v.previousClose) +
              ' → ' +
              money(v.close) +
              ' · Volume ' +
              v.previousVolume.toLocaleString('en-IN') +
              ' → ' +
              v.volume.toLocaleString('en-IN'),
          ],
          [
            'Momentum',
            v.momentum,
            '21 / 63 / 126 sessions · ' + plan.trend.map((r) => (100 * r).toFixed(1) + '%').join(' / '),
          ],
        ].map(([name, pass, detail]) => (
          <div key={name}>
            <strong>{name}</strong>
            <span style={{ color: pass ? 'var(--green)' : 'var(--text-muted)' }}>
              {pass ? 'Pass' : 'Fail'}
            </span>
            <small>{detail}</small>
          </div>
        ))}
      </div>
    </>
  );
}

function StockReplay({ comparisons, variant }) {
  const [selected, setSelected] = useState('');
  const [date, setDate] = useState('');
  const log = comparisons.consensus.result.log;
  const symbols = [...new Set(log.map((p) => p.symbol))].sort();
  const latest = log.find((p) => p.qty) ?? log.find((p) => p.confirmed) ?? log[0];
  const symbol = symbols.includes(selected) ? selected : latest.symbol;
  const plans = log.filter((p) => p.symbol === symbol).sort((a, b) => b.date.localeCompare(a.date));
  const plan = plans.find((p) => p.date === date) ?? plans.find((p) => p.qty) ?? plans[0];
  // Simulations retain input order. Match the same saved signal, even when
  // another strategy entered later or skipped it due to other holdings.
  const index = log.indexOf(plan);
  return (
    <section className="card sim-stock">
      <header>
        <h2>Compare one stock</h2>
        <label>
          Stock
          <select
            value={symbol}
            onChange={(e) => {
              setSelected(e.target.value);
              setDate('');
            }}
          >
            {symbols.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Signal date
          <select value={plan.date} onChange={(e) => setDate(e.target.value)}>
            {plans.map((p) => (
              <option key={p.date}>{p.date}</option>
            ))}
          </select>
        </label>
      </header>
      <strong>{symbol} · Multi-strategy</strong>
      <Confirmations plan={plan} />
      <div className="sim-table">
        <table>
          <thead>
            <tr>
              <th>Strategy</th>
              <th>Status</th>
              <th>Shares</th>
              <th>Net if sold</th>
              <th>Decision</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(comparisons).map(([key, run]) => {
              const p = run.result.log[index];
              const net = p.qty && !p.stale && run.report.reconciled ? p.pnl - (p.exitCost || 0) : null;
              return (
                <tr key={key} className={key === variant ? 'sim-selected' : ''}>
                  <td>{variants[key].name}</td>
                  <td>{p.status}</td>
                  <td>{p.qty ?? '—'}</td>
                  <td style={{ color: tone(net) }}>{money(net)}</td>
                  <td>{p.stale ? 'Missing holding data' : p.exit || p.reason}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small>
        Each row uses its own portfolio and risk limits for the same signal. Open trades include estimated
        sale costs. Only the selected strategy contributes to portfolio totals.
      </small>
    </section>
  );
}

function Decisions({ log, variant }) {
  const [filter, setFilter] = useState('All');
  const [query, setQuery] = useState('');
  const rows = log.filter(
    (p) => (filter === 'All' || filter === p.status) && p.symbol.includes(query.trim().toUpperCase()),
  );
  return (
    <section className="card">
      <header>
        <h2>Trade decisions · {rows.length}</h2>
        <input
          type="search"
          placeholder="Filter symbol"
          aria-label="Filter symbol"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Decision status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {['All', 'Closed', 'Open', 'Skipped', 'Missing', 'Waiting'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </header>
      <div className="sim-log">
        {!rows.length && <p>No matching decisions.</p>}
        {rows.map((p) => (
          <details key={p.symbol + p.date}>
            <summary>
              <strong>{p.symbol}</strong> · {p.date} · {p.status} {p.qty && ' · ' + p.qty + ' shares'}
              <b style={{ color: tone(p.pnl) }}>{p.pnl != null && money(p.pnl)}</b>
              <small>{p.exit || p.reason}</small>
            </summary>
            {p.votes && <Confirmations plan={p} />}
            {variants[variant].steady && p.continuity && (
              <p>
                Prior 63 sessions · {p.continuity.up} up / {p.continuity.down} down · Return excluding best
                day {(100 * p.continuity.remaining).toFixed(2)}%
              </p>
            )}
            {p.openPrice != null && (
              <p>
                Opening price {money(p.openPrice)} · Required open {money(p.entry)} to below {money(p.t1)}
                {p.rangeStop != null &&
                  ' · Range stop ' +
                    money(p.rangeStop) +
                    ' · Open minus ¼ ATR ' +
                    money(p.openPrice - 0.25 * p.atr)}
              </p>
            )}
            {p.netReward != null && (
              <p>
                After estimated costs · {p.t1 ? 'T2' : 'T1'} gain {money(p.netReward)} · Planned stop loss{' '}
                {money(p.netLoss)}
                {variants[variant].netRisk && ' · Minimum 1:1'}
              </p>
            )}
            {p.rank && (
              <p>
                Rank #{p.rank} · {p.score}/100 · Breakout {(100 * p.factors[0]).toFixed(2)}% · Volume{' '}
                {p.factors[1].toFixed(2)}× · DMA spread {(100 * p.factors[2]).toFixed(2)}% · Planned
                reward/risk {p.factors[3].toFixed(2)} · Turnover {money(p.factors[4])}
              </p>
            )}
            {p.entry && (
              <p>
                {variants[variant].retest ? 'Breakout level ' + money(p.pivot) : 'Trigger ' + money(p.entry)}
                {p.confirmed &&
                  (p.votes
                    ? ' · Setup confirmed '
                    : variants[variant].nr7
                      ? ' · NR7 confirmed '
                      : ' · Retest confirmed ') + p.confirmed}
                {' · Initial stop ' + money(p.initialStop ?? p.stop)}
                {p.stop > p.initialStop && ' · Raised stop ' + money(p.stop)}
                {p.t1 && ' · T1 ' + money(p.t1)}
                {' · ' + (variants[variant].runner ? 'T2 screen' : 'Target') + ' ' + money(p.target)} ·
                Session {p.attempt || 'pending'}
              </p>
            )}
            {p.cap != null && (
              <p>
                Available allocation {money(p.cap)} · Risk budget {money(p.budget)}
              </p>
            )}
            {p.qty && (
              <>
                <p>
                  {p.reason} Bought {p.qty} × {money(p.fill)} · Invested {money(p.invested)} · Planned loss{' '}
                  {money(p.risk)}
                </p>
                <p>
                  {p.exit ? p.exitDate + ' · Sold at ' + money(p.sold) : 'Marked at ' + money(p.mark)} ·{' '}
                  {p.held} sessions · Estimated fees {money(p.fees)}
                </p>
              </>
            )}
            {p.qty && <small>Estimated slippage {money(p.slippage)} · Included in the fill prices</small>}
            {p.exitCost != null && (
              <small>
                Estimated future delivery sale at last mark · {money(p.exitCost)} in fees and slippage
              </small>
            )}
            {p.stale && <p>Missing holding-period candle. Result is incomplete.</p>}
            {p.checks?.map((c) => (
              <small key={c}>{c}</small>
            ))}
          </details>
        ))}
      </div>
    </section>
  );
}

export default function SwingPortfolio() {
  const [mode, setMode] = useState(() =>
    localStorage.getItem('swing.mode') in modes ? localStorage.getItem('swing.mode') : 'reset',
  );
  const [feeModel, setFeeModel] = useState(() => {
    const saved = localStorage.getItem('swing.fees');
    return Object.hasOwn(feeModels, saved) ? saved : 'upstox';
  });
  const pricing = feeModels[feeModel];
  function changePricing(key) {
    setFeeModel(key);
    localStorage.setItem('swing.fees', key);
  }
  const [metric, setMetric] = useState('net');
  const [amount, setAmount] = useState(() => localStorage.getItem('swing.amount') || '10000');
  const { input, status, loading, retry } = useReplay();
  const valid = Number(amount) >= 1 && Number(amount) <= 1e9 && Number.isInteger(+amount);
  const [variant, setVariant] = useState(() => {
    const saved = localStorage.getItem('swing.variant');
    return Object.hasOwn(variants, saved) ? saved : 'original';
  });
  const policy = variants[variant];
  function loadUpstoxExample() {
    setAmount('10000');
    setMode('compound');
    setVariant('consensus');
    changePricing('upstox');
    localStorage.setItem('swing.amount', '10000');
    localStorage.setItem('swing.mode', 'compound');
    localStorage.setItem('swing.variant', 'consensus');
  }
  const comparisons = useMemo(() => {
    if (!valid || !input?.plans.length) return null;
    return Object.fromEntries(
      Object.keys(variants).map((key) => {
        const result = simulate(input, +amount, mode, key, feeModel);
        return [key, { result, report: replayReport(result) }];
      }),
    );
  }, [input, amount, mode, valid, feeModel]);
  const sensitivity = useMemo(() => {
    if (!comparisons) return [];
    return Object.entries(feeModels).map(([key, model]) => {
      const result =
        key === feeModel ? comparisons[variant].result : simulate(input, +amount, mode, variant, key);
      return { key, name: model.name, result, report: replayReport(result) };
    });
  }, [comparisons, input, amount, mode, variant, feeModel]);
  const entryStress = useMemo(() => {
    if (!comparisons || !policy.gap) return [];
    return [5, 25, 50].map((bps) => {
      const run =
        bps === 5 ? comparisons[variant].result : simulate(input, +amount, mode, variant, feeModel, bps);
      const stats = replayReport(run);
      return {
        bps,
        count: run.log.filter((p) => p.qty).length,
        net: stats.reconciled ? stats.netAfterExit : null,
      };
    });
  }, [comparisons, input, amount, mode, variant, feeModel, policy]);
  const { result, report } = comparisons?.[variant] || {};
  const last = result?.months.at(-1);
  const closed = result?.log.filter((p) => p.status === 'Closed') || [];
  const wins = closed.filter((p) => p.pnl > 0).length;
  const usable = last && report.included > 0 && report.reconciled;
  const partial = result?.partial || input?.capped;
  const baseline = comparisons?.nr7Gap.report;
  return (
    <div className="swing-sim">
      <section className="card">
        <header>
          <h2>
            <ChartNoAxesCombined size={18} /> Portfolio Simulator
          </h2>
          <span>Completed months · Historical replay only</span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={loadUpstoxExample}
            title="Set ₹10,000 starting capital, compound mode, Upstox fees and multi-strategy"
          >
            Try multi-strategy · Upstox · ₹10,000 once
          </button>
        </header>
        <div className="sim-controls">
          <label>
            {mode === 'compound' ? 'Starting' : 'Monthly'} capital (₹)
            <input
              type="number"
              min="1"
              max="1000000000"
              step="1"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                localStorage.setItem('swing.amount', e.target.value);
              }}
            />
          </label>
          <div>
            <nav className="swing-tabs" aria-label="Capital mode">
              {Object.entries(modes).map(([key, [label]]) => (
                <button
                  key={key}
                  aria-pressed={key === mode}
                  onClick={() => {
                    setMode(key);
                    localStorage.setItem('swing.mode', key);
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
            <small>{modes[mode][1]}</small>
          </div>
        </div>
        {!valid && <p role="alert">Enter whole rupees from ₹1 to ₹1,00,00,00,000.</p>}
        <div className="sim-controls sim-fees">
          <label>
            Estimated charges
            <select value={feeModel} onChange={(e) => changePricing(e.target.value)}>
              {Object.entries(feeModels).map(([key, model]) => (
                <option key={key} value={key}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>
          <div>
            <small>
              {pricing.description}{' '}
              {pricing.url && (
                <a href={pricing.url} target="_blank" rel="noreferrer">
                  Published rates
                </a>
              )}
            </small>
            {valid && (
              <small>
                Starting risk limit {money(+amount * 0.01)} per trade · Fixed delivery costs{' '}
                {money(pricing.fee(0) + pricing.fee(0, true))} per round trip before variable costs and
                slippage.
              </small>
            )}
          </div>
        </div>
        <details>
          <summary>Risk limits & execution rules</summary>
          <p>
            1% planned loss per trade · 3% combined risk · 25% per stock · 4 positions · No leverage. Stop new
            entries at a 5% monthly drop. Gaps can exceed limits.
          </p>
          <p>
            All eight scanner checks must pass. Rank by breakout and volume (25% each), trend and reward/risk
            (20% each), turnover (10%). Ties use symbol order.
          </p>
          <p>
            {policy.consensus
              ? 'Only the opening price immediately after the first qualifying close can trigger a trade. Each stock can have one open position.'
              : policy.gap
                ? 'Only the session immediately after NR7 can qualify. The opening print is a reference price. A delayed fill can change eligibility and quantity.'
                : policy.retest
                  ? 'Cancel if the stop or T2 is touched before confirmation. The stop can tighten to 0.5% below the retest low. Skip an open below the breakout level.'
                  : 'Trigger valid next session only. Buy at the trigger or higher open.'}{' '}
            Stop first on ambiguous bars. Open positions use closing prices and exclude future exit costs.
          </p>
          <p>
            Estimate includes 5 bps slippage per side, STT, exchange and regulatory fees, GST and stamp duty.
            {feeModel !== 'legacy' &&
              ' Size for delivery and settle same-day exits at intraday rates without DP charges.'}{' '}
            One schedule applies across all months. Actual charges may differ.
          </p>
        </details>
        <p role="status">
          {status ||
            (input?.plans.length
              ? input.plans.length +
                ' saved signals (latest 500) · Through ' +
                input.through +
                ' · Auto refresh every 5 min'
              : 'No recorded setups in completed months.')}
        </p>
      </section>
      {comparisons && (
        <section className="card sim-variants">
          <header>
            <h2>Compare strategies</h2>
            <span>{pricing.name} estimates · Same capital and signals</span>
          </header>
          <div className="sim-choice" role="group" aria-label="Replay strategy">
            {Object.entries(comparisons).map(([key, run]) => {
              const available = run.report.included > 0 && run.report.reconciled;
              const entries = run.result.months.reduce((n, m) => n + m.trades, 0);
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={variant === key}
                  onClick={() => {
                    setVariant(key);
                    localStorage.setItem('swing.variant', key);
                  }}
                >
                  <b>{variants[key].name}</b>
                  <strong style={{ color: available ? tone(run.result.net) : undefined }}>
                    {available ? (entries ? money(run.result.net) : 'No trades') : '—'}
                  </strong>
                  <small>
                    {entries
                      ? run.report.closed + ' closed · ' + (entries - run.report.closed) + ' open'
                      : '0 entries'}
                    {available && entries > 0 && ' · ' + run.result.drawdown.toFixed(2) + '% DD'}
                  </small>
                  {available && entries > 0 && <small>2× costs · {money(run.report.doubleCosts)}</small>}
                  {(run.result.partial || input.capped) && <small>Partial history</small>}
                </button>
              );
            })}
          </div>
          <p>
            Net P&amp;L for the entire replay. DD is maximum drawdown. Select a strategy to inspect its
            results below.
          </p>
          <p>
            <b>{variants[variant].name}</b> · All eight scanner checks apply.
            {variants[variant].steady &&
              ' Over the 63 sessions before the signal, up days must outnumber down days and the return must stay positive without the strongest day.'}
            {policy.consensus &&
              ' Within five sessions, require two of three checks on one close. NR7 means the narrowest range in seven sessions. A pullback needs both a lower close and lower positive volume. Momentum requires positive 21, 63 and 126 session returns before the breakout. Cancel if the original stop is hit or price closes below the breakout level. The next open must be at least 0.1% above the confirmation high and below T1. Set T1 and T2 at 1.5 and 3 ATRs above the trigger. Keep the tightest stop of the original stop, 0.1% below the confirmation low and ¼ ATR below the open.'}
            {policy.nr7 &&
              policy.gap &&
              ' Within five sessions, wait for a daily range narrower than all six before it. Cancel if the original stop is hit or price closes below the breakout level. The next open must be at least 0.1% above the narrow day’s high and below T1. Use the tightest stop of the original stop, 0.1% below the narrow day’s low and ¼ ATR below the open. T1 and T2 are 1.5 and 3 signal-day ATRs above the new trigger.'}
            {policy.nr7 &&
              !policy.gap &&
              ' Look for a range narrower than each of the prior six within five sessions. Cancel on a stop touch or close below the breakout level. Buy 0.1% above the narrow day’s high next session, with a stop 0.1% below its low or the original stop, whichever is higher. Recalculate T1 and T2 at 1.5 and 3 signal-day ATRs above the new trigger.'}
            {policy.netRisk &&
              ' Estimated ' +
                (policy.runner || policy.retest ? 'T2' : 'T1') +
                ' gain must cover the planned stop loss after fees and slippage.'}
            {policy.runner
              ? ' T2 is only an entry check. After a close at or above T1, raise the next session’s stop to the higher of entry price or close minus two signal-day ATRs. Never lower it. Exit at the stop or the 15th close.'
              : policy.retest
                ? ' Within three sessions, the low must reach the prior high plus 0.25 ATR or lower and the close must finish above that high. Buy at the following open. Exit at T2, the stop or the fifth close.'
                : ' Exit at T1, the stop or the fifth close.'}
            {variant === 'original' && ' No additional filters.'}
          </p>
          {usable && (
            <div className="sim-sensitivity">
              <h3>{policy.name} · Effect of charges</h3>
              <small>
                Each estimate recalculates which orders fit the risk limits and how many shares can be bought.
                Select a row to apply it to every strategy.
              </small>
              <div className="sim-fee-options">
                {sensitivity.map(({ key, name, result: r, report: stats }) => {
                  const trades = r.log.filter((p) => p.qty).length;
                  const ok = stats.included > 0 && stats.reconciled;
                  return (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={key === feeModel}
                      onClick={() => changePricing(key)}
                    >
                      <b>{name}</b>
                      <span>
                        {trades} entered · {stats.closed} closed
                      </span>
                      <strong style={{ color: ok ? tone(r.net) : undefined }}>
                        {ok ? (trades ? money(r.net) : 'No trades') : '—'}
                      </strong>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {usable && policy.gap && (
            <div className="sim-sensitivity">
              {policy.consensus && !partial && baseline.reconciled && !comparisons.nr7Gap.result.partial && (
                <>
                  <h3>After estimated exit costs</h3>
                  <div className="sim-issues">
                    <span>
                      Multi-strategy{' '}
                      <b style={{ color: tone(report.netAfterExit) }}>{money(report.netAfterExit)}</b>
                    </span>
                    <span>
                      NR7 gap{' '}
                      <b style={{ color: tone(baseline.netAfterExit) }}>{money(baseline.netAfterExit)}</b>
                    </span>
                    <span>
                      Difference{' '}
                      <b style={{ color: tone(report.netAfterExit - baseline.netAfterExit) }}>
                        {money(report.netAfterExit - baseline.netAfterExit)}
                      </b>
                    </span>
                    {report.bestWin != null && (
                      <span>
                        Without largest win{' '}
                        <b style={{ color: tone(report.netAfterExit - report.bestWin) }}>
                          {money(report.netAfterExit - report.bestWin)}
                        </b>
                      </span>
                    )}
                  </div>
                </>
              )}
              <h3>Opening price sensitivity · {pricing.name}</h3>
              <small>
                Experimental setup. Daily candles cannot confirm the fill after the opening print. Each
                scenario recalculates entries, quantities and net P&amp;L including an estimated sale of open
                positions.
              </small>
              <div className="sim-issues">
                {entryStress.map(({ bps, count, net }) => (
                  <span key={bps}>
                    Open + {(bps / 100).toFixed(2)}% · {count} entered ·{' '}
                    <b style={{ color: tone(net) }}>{count ? money(net) : 'No trades'}</b>
                  </span>
                ))}
              </div>
            </div>
          )}
          {usable && !result.log.some((p) => p.qty) && (
            <div className="sim-issues">
              <span className="sim-caution">No entries</span>
              {report.skips.map(([reason, count]) => (
                <span key={reason}>
                  <b>{count}</b> {reason}
                </span>
              ))}
            </div>
          )}
          {report.bestWin && result.net > 0 && report.bestWin > result.net / 2 && (
            <p className="sim-caution">
              Largest win {money(report.bestWin)} · Net excluding it {money(report.withoutBestWin)}. One trade
              accounts for over half the net result.
            </p>
          )}
          {report.closed < 30 && (
            <p className="sim-caution">
              Small sample · {report.closed} closed trades. These comparisons use the same historical period.
            </p>
          )}
        </section>
      )}
      {comparisons && <StockReplay comparisons={comparisons} variant={variant} />}
      {report && <Coverage report={report} input={input} loading={loading} retry={retry} />}
      {usable && (
        <>
          <div className="sim-metrics">
            {[
              [partial ? 'Partial net P&L' : 'Net P&L', money(result.net), result.net],
              [mode === 'reset' ? 'Latest month equity' : 'Final equity', money(last.end)],
              ['Total funded', money(result.deposits)],
              ['Max drawdown', result.drawdown.toFixed(2) + '%'],
            ].map(([title, value, n]) => (
              <div key={title} className="card">
                <small>{title}</small>
                <strong style={{ color: tone(n) }}>{value}</strong>
              </div>
            ))}
          </div>
          <Research report={report} result={result} partial={partial} />
          <section className="card">
            <header>
              <h2>{partial ? 'Partial portfolio equity' : 'Portfolio equity'}</h2>
              <span>
                Cash {money(result.cash)} · Estimated fees {money(result.fees)}
              </span>
            </header>
            <p>
              {closed.length} closed · {wins} wins ·{' '}
              {closed.length ? ((wins * 100) / closed.length).toFixed(1) + '% win rate' : 'Win rate pending'}{' '}
              · {result.log.filter((p) => p.status === 'Open').length} open ·{' '}
              {result.log.filter((p) => p.status === 'Skipped').length} skipped
            </p>
            <nav className="swing-tabs sim-chart-toggle" aria-label="Chart series">
              <button aria-pressed={metric === 'net'} onClick={() => setMetric('net')}>
                Cumulative P&L
              </button>
              <button aria-pressed={metric === 'equity'} onClick={() => setMetric('equity')}>
                Equity
              </button>
            </nav>
            <small>
              {metric === 'net'
                ? 'Running net result including open P&L. Deposits and resets are excluded.'
                : 'Daily portfolio value including funding changes.'}{' '}
              {mode === 'reset' && 'Equity and drawdown reset monthly.'}
            </small>
            {result.curve.length > 0 && (
              <ResponsiveContainer width="100%" height={205}>
                <LineChart data={result.curve} margin={{ top: 18, right: 14 }}>
                  <XAxis
                    dataKey="date"
                    minTickGap={46}
                    fontSize={10}
                    tick={{ fill: 'var(--text-muted)' }}
                    tickFormatter={(d) => d.slice(5)}
                  />
                  {metric === 'net' && (
                    <ReferenceLine y={0} stroke="var(--text-muted)" strokeDasharray="4 4" />
                  )}
                  <YAxis
                    domain={['auto', 'auto']}
                    width={64}
                    fontSize={10}
                    tick={{ fill: 'var(--text-muted)' }}
                  />
                  <Tooltip formatter={money} contentStyle={{ background: 'var(--bg-elevated)' }} />
                  <Line
                    name={metric === 'net' ? 'Net P&L' : 'Equity'}
                    dataKey={metric}
                    stroke="var(--cyan)"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
            <h2>Monthly results</h2>
            <div className="sim-table">
              <table>
                <thead>
                  <tr>
                    {[
                      'Month',
                      'Covered / saved',
                      'Opening incl. funds',
                      'Entries',
                      'Win / loss / flat',
                      'Net P&L',
                      'Return',
                      'Closing',
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.timeline.map((m) => (
                    <tr key={m.month}>
                      <td>
                        {m.month}
                        {m.halted ? ' · Halted' : ''}
                      </td>
                      <td style={{ color: m.covered < m.count ? 'var(--amber)' : undefined }}>
                        {m.count ? m.covered + ' / ' + m.count : '—'}
                      </td>
                      <td>{money(m.opening)}</td>
                      <td>{m.trades}</td>
                      <td>
                        {m.wins} / {m.losses} / {m.flat}
                      </td>
                      <td style={{ color: tone(m.pnl) }}>{money(m.pnl)}</td>
                      <td>{m.pct.toFixed(2)}%</td>
                      <td>{money(m.end)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {result?.log.length > 0 && <Decisions key={variant + feeModel} log={result.log} variant={variant} />}
    </div>
  );
}

function Coverage({ report, input, loading, retry }) {
  const incomplete = report.included < report.total || input.capped;
  const sources = [];
  if (input.sources.has('local') || input.sources.has('api')) sources.push('Yahoo daily');
  if (input.sources.has('limited')) sources.push('Upstox daily');
  return (
    <section className={'card sim-coverage' + (incomplete ? ' incomplete' : '')}>
      <header>
        <h2>
          <Database size={16} /> Signal coverage
        </h2>
        <span>{sources.join(' + ') || 'No history available'}</span>
        {incomplete && (
          <button className="btn btn-ghost" onClick={retry} disabled={loading}>
            <RefreshCw size={14} /> Refresh history
          </button>
        )}
      </header>
      <div className="sim-meter">
        <strong>{report.coverage.toFixed(1)}%</strong>
        <div>
          <b>
            {report.included} of {report.total} signals checked
          </b>
          <progress aria-label="Signals checked" max={report.total} value={report.included} />
        </div>
        <span>{report.closed} closed trades</span>
      </div>
      {report.issues.length > 0 && (
        <div className="sim-issues">
          {report.issues.map(([label, n]) => (
            <span key={label}>
              <b>{n}</b> {label}
            </span>
          ))}
        </div>
      )}
      {incomplete && (
        <p>
          Partial sample. Missing history can change the ranking and cash available for other trades.
          {input.capped && ' History is limited to the latest 500 signals.'}
          {input.limited && ' This server has limited daily history.'}
        </p>
      )}
      {!report.reconciled && (
        <p role="alert">Totals could not be reconciled with the recorded positions. Performance is hidden.</p>
      )}
    </section>
  );
}

function Research({ report, result, partial }) {
  return (
    <section className="card sim-research">
      <header>
        <h2>Strategy review</h2>
        <span>{partial ? 'Partial history' : 'Saved signals only'}</span>
      </header>
      <div className="sim-review-grid">
        <div>
          <h3>Cost impact</h3>
          <dl>
            {[
              ['Before costs', report.gross],
              ['Estimated fees', -result.fees],
              ['Slippage', -result.slippage],
              ['Net result', result.net],
              ['Closed P&L', report.realized],
              ['Open P&L', report.unrealized],
              ...(result.openExitCost > 0
                ? [
                    ['Estimated open position exit costs', -result.openExitCost],
                    ['Net if sold at last marks', report.netAfterExit],
                  ]
                : []),
              ['Largest closed win', report.bestWin],
              ['Net excluding largest win', report.withoutBestWin],
              ['If costs doubled', report.doubleCosts],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd style={{ color: tone(value) }}>{money(value)}</dd>
              </div>
            ))}
          </dl>
          <small>
            Both checks keep quantities and other trades fixed. The cost stress test deducts estimated fees
            and slippage a second time.
          </small>
        </div>
        <div>
          <h3>Earlier vs. recent months</h3>
          {report.periods.map((p) => (
            <div className="sim-period" key={p.from}>
              <div>
                <b>{p.from === p.to ? p.from : p.from + ' – ' + p.to}</b>
                <small>
                  {p.covered} of {p.count} signals checked · {p.closes} closed
                </small>
              </div>
              <strong style={{ color: tone(p.net) }}>{money(p.net)}</strong>
            </div>
          ))}
          {report.periods.length ? (
            <small>
              Last third of months compared with earlier months. Both periods use the same rules and may share
              positions.
            </small>
          ) : (
            <p>Period comparison needs at least three completed months.</p>
          )}
          {report.closed < 30 && (
            <p className="sim-caution">
              Only {report.closed} closed trades. A few outcomes can dominate the result.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
