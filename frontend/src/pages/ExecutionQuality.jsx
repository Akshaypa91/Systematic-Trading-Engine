import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Gauge, ArrowRight, Layers, Info, ReceiptText, ChartColumn, Search } from 'lucide-react';
import DeskHeader from '../components/DeskHeader';
import { ReviewState, Metric } from '../components/ReviewPanel';
import AppShell from '../components/AppShell';
import { liveAPI } from '../services/api';
import { useTradingMode } from '../context/TradingModeContext';
import './ExecutionQuality.css';

const bps = v => v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)} bps`;
const money = v => v == null ? '—' : v.toLocaleString('en-IN', {
  style: 'currency', currency: 'INR', signDisplay: 'exceptZero',
});
const color = v => v > 0 ? 'var(--red)' : v < 0 ? 'var(--green)' : 'var(--text-primary)';

function Symbols({ bySymbol }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('cost');
  const rows = Object.entries(bySymbol).filter(([name]) => name.toUpperCase().includes(query.trim().toUpperCase()))
    .sort((a,b) => sort === 'name' ? a[0].localeCompare(b[0]) :
      sort === 'count' ? b[1].count - a[1].count : b[1].avgBps - a[1].avgBps);
  return <section className="card eq-panel eq-symbols">
    <div className="eq-tools">
      <h2><ChartColumn size={17}/>Slippage by symbol</h2>
      <label><Search size={15}/><input type="search" aria-label="Filter symbols" placeholder="Find symbol" value={query} onChange={e => setQuery(e.target.value)}/></label>
      <select aria-label="Sort symbols" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="cost">Highest slippage</option><option value="count">Most fills</option><option value="name">Symbol A–Z</option>
      </select>
    </div>
    <table>
      <thead><tr><th>Symbol</th><th>Fills</th><th>Avg. slippage</th></tr></thead>
      <tbody>{rows.map(([symbol, row]) => <tr key={symbol}>
        <th scope="row">{symbol}</th><td>{row.count}</td>
        <td style={{color:color(row.avgBps)}}>{bps(row.avgBps)}</td>
      </tr>)}</tbody>
    </table>
    {!rows.length && <p role="status">No matching symbols. <button onClick={() => setQuery('')}>Clear search</button></p>}
  </section>;
}

export function FillReport({ report: s }) {
  const hasFills = s.count > 0;
  const outcomes = s.outcomes;
  const emptyTitle = !s.totalOrders ? 'No broker orders recorded' :
    s.pricedOrders === 0 ? 'Waiting for fill prices' : 'No comparable fills';
  const emptyText = !s.totalOrders ? 'Paper trades stay in your paper portfolio. This report uses orders recorded through the broker.' :
    s.pricedOrders === 0 ? 'None of the recorded orders has an average fill price yet.' :
    'An order needs both an expected price and an average fill price to measure slippage.';
  return <>
    <dl className="card review-metrics" aria-label="Execution summary">
      <Metric label="Comparable fills" value={s.count} hint={s.comparableOrders > s.count ? 'Latest 500' : 'Orders with both prices'}/>
      <Metric label="Average slippage" value={bps(hasFills ? s.avgSlippageBps : null)} color={color(s.avgSlippageBps)}/>
      <Metric label="Median slippage" value={bps(hasFills ? s.medianSlippageBps : null)} color={color(s.medianSlippageBps)}/>
      <Metric label="Net slippage cost" value={money(hasFills ? s.totalSlippageCost : null)} color={color(s.totalSlippageCost)}
        hint={hasFills && s.totalSlippageCost == null ? 'Missing fill quantity' : 'Excludes fees'}/>
    </dl>
    <div className="eq-grid">
      <section className="card eq-panel">
        {hasFills ? <>
          <h2><ChartColumn size={17}/>Fill outcomes</h2>
          <div className="eq-rate"><strong>{(s.favorableRate * 100).toFixed(1)}%</strong> filled at a better price</div>
          {outcomes && <>
            <div className="eq-bar" aria-hidden="true">
              <span style={{flex:outcomes.improved}}/><span style={{flex:outcomes.unchanged}}/><span style={{flex:outcomes.adverse}}/>
            </div>
            <ul className="eq-legend"><li>Better <b>{outcomes.improved}</b></li><li>At price <b>{outcomes.unchanged}</b></li><li>Worse <b>{outcomes.adverse}</b></li></ul>
          </>}
          <p>Worst slippage <b style={{color:color(s.worstSlippageBps)}}>{bps(s.worstSlippageBps)}</b></p>
        </> : <>
          <h2><ReceiptText size={18}/>{emptyTitle}</h2>
          <p>{emptyText}</p>
          <Link to="/orders" className="btn btn-ghost">View order history <ArrowRight size={15}/></Link>
        </>}
      </section>
      <section className="card eq-panel">
        <h2><Layers size={17}/>Order coverage <small>All time</small></h2>
        <dl className="eq-coverage">
          {[['Recorded orders',s.totalOrders],['With a fill price',s.pricedOrders],['With both prices',s.comparableOrders]].map(([label,n]) =>
            <div key={label}><dt>{label}</dt><dd>{n ?? '—'}</dd></div>)}
        </dl>
      </section>
    </div>
    {hasFills && <Symbols bySymbol={s.bySymbol || {}}/>}
    <section className="card eq-panel eq-guide">
      <h2><Info size={17}/>Reading slippage</h2>
      <p>Each order counts once, using its average fill price. One basis point (bp) equals 0.01% of the expected price.</p>
      <div className="eq-examples">
        <div><b>− Better price</b>Buy lower or sell higher than expected</div>
        <div><b>0 At price</b>Fill matches the expected price</div>
        <div><b>+ Worse price</b>Buy higher or sell lower than expected</div>
      </div>
      {hasFills && s.suggestedBacktestSlippagePct != null && <p>Backtest estimate · {(s.suggestedBacktestSlippagePct * 10000).toFixed(2)} bps ({(s.suggestedBacktestSlippagePct * 100).toFixed(3)}%)</p>}
    </section>
  </>;
}

export default function ExecutionQuality() {
  const { brokerLinked } = useTradingMode();
  const [data, setData] = useState(null);
  const [updated, setUpdated] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(false);
  const pending = useRef(false);
  const load = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    try {
      const res = await liveAPI.executionQuality();
      const report = res.data?.data;
      if (report?.schemaReady !== false && !Number.isInteger(report?.count)) throw new Error('Invalid report');
      setData(report);
      setUpdated(new Date().toLocaleTimeString('en-GB', { timeZone:'Asia/Kolkata' }));
      setErr(false);
    } catch { setErr(true); }
    finally { pending.current = false; setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  return <AppShell><main className="page-content"><div className="eq-report">
    <DeskHeader icon={Gauge} title="Execution Quality" subtitle="Broker orders · Up to 500 recent comparable fills" refresh={load} busy={loading}>
      {updated && <span className="review-time">Updated {updated} IST</span>}
    </DeskHeader>
    {!brokerLinked && <p className="eq-offline">Broker offline · Only saved orders are available.</p>}
    {err && <div role="alert" className="journal-error">Unable to update execution quality. {data ? 'Showing the last saved report.' : 'Try Refresh again.'}</div>}
    {loading && !data && <ReviewState loading title="Loading report…"/>}
    {data && (data.schemaReady === false ?
      <ReviewState icon={Info} title="Slippage tracking needs a database update">
        From the backend directory, run <code>node scripts/run-sql.js scripts/migrate-exec-quality.sql</code>
      </ReviewState> : <FillReport report={data}/>)}
  </div></main></AppShell>;
}
