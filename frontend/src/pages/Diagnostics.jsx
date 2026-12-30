import { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Radio, Gauge, Info, AlertTriangle, ArrowRight, Layers, Cable } from 'lucide-react';
import AppShell from '../components/AppShell';
import DeskHeader from '../components/DeskHeader';
import { ReviewState, Metric } from '../components/ReviewPanel';
import { liveAPI } from '../services/api';
import { useWS } from '../context/WSContext';
import { feedSummary, timingSummary } from '../utils/diagnostics.mjs';
import './Diagnostics.css';

const clock = value => value ? new Date(value).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }) + ' IST' : '—';
const ms = value => Number.isFinite(value) ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' ms' : '—';
function uptime(s) {
  if (s == null) return '—';
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

function Timing({ latency }) {
  const { rows, count, total } = timingSummary(latency);
  return <section className="card diag-panel">
    <h2><Gauge size={17}/>Reaction latency <small>{count} of 3 stages measured</small></h2>
    <table>
      <thead><tr><th>Stage</th><th>Median</th><th title="95th percentile">P95</th><th>Samples</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.label}>
        <th scope="row">{row.label}</th><td>{ms(row.median)}</td><td>{ms(row.p95)}</td><td>{row.samples ?? '—'}</td>
      </tr>)}</tbody>
    </table>
    <div className="diag-estimate"><span>Estimated reaction</span><strong>{total == null ? 'Incomplete' : ms(total)}</strong></div>
    <p>{total == null ? 'Waiting for ' + rows.filter(r => !Number.isFinite(r.median)).map(r => r.label.toLowerCase()).join(' and ') + ' samples.'
      : 'The estimate adds the three stage medians. Individual requests may differ.'}
      {latency?.sampleWindow && ` Each stage uses up to ${latency.sampleWindow} recent samples.`}</p>
  </section>;
}

export function Report({ diag, socket, latency, failed }) {
  const { title, detail, feed, polling, symbols, active, missing } = feedSummary(diag);
  const { websocket: ws = {}, brokerAuthenticated: auth, dataGaps = [] } = diag;
  const stream = ws.enabled === false ? 'Disabled' : ws.connected ? 'Connected' : 'Offline';
  const count = polling ? symbols.length : ws.subscribedCount ?? symbols.length;
  const rows = [
    ['Browser socket', socket, socket === 'connected'],
    ['Upstox session', auth == null ? 'Unknown' : auth ? 'Connected' : 'Disconnected', auth],
    ['Provider socket', stream, ws.enabled === false ? undefined : ws.connected],
    ['Socket reconnects', ws.reconnectCount ?? '—'],
    ['Server uptime', uptime(diag.process?.uptimeSec)],
    ['Feed clients', diag.feed?.connectedClients ?? '—'],
    ['Active subscriptions', diag.feed?.activeSubscriptions ?? '—'],
    ...(ws.connectedAt ? [['Socket opened', clock(ws.connectedAt)]] : []),
  ];
  return <>
    <section className={'card diag-source' + (active && !failed ? ' receiving' : '')}>
      <Radio size={22}/>
      <div><h2>{failed ? 'Last known status · ' : ''}{title}</h2><p>{detail}</p></div>
      {auth === false && !failed && <Link className="btn btn-ghost" to="/trade">Open broker panel <ArrowRight size={15}/></Link>}
    </section>
    {diag.process?.recentlyRestarted && <p className="diag-restart"><Info size={15}/>
      Server restarted {uptime(diag.process.uptimeSec)} ago. Tick counters reset and live execution may have stopped. Check its status before continuing.
    </p>}
    <dl className="card review-metrics">
      <Metric label="Tick rate" value={feed.tickRate == null ? '—' : feed.tickRate + '/s'} hint="Last 5 seconds"/>
      <Metric label="Total ticks" value={feed.tickCount?.toLocaleString('en-IN') ?? '—'} hint={polling ? 'REST poller' : 'Provider socket'}/>
      <Metric label="API response" value={ms(latency)} hint="Diagnostics request"/>
      <Metric label="Cached prices" value={feed.cachedPrices ?? '—'} hint={count + ' subscribed'}/>
    </dl>
    <div className="diag-panels">
      <section className="card diag-panel">
        <h2><Cable size={17}/>Connections</h2>
        <dl>{rows.map(([label, value, ok]) => <div key={label}>
          <dt>{label}</dt><dd data-ok={ok}>{value}</dd>
        </div>)}</dl>
      </section>
      <Timing latency={diag.latency}/>
    </div>
    <section className="card diag-panel">
      <h2><Layers size={17}/>Subscribed instruments <small>{feed.lastTickTs ? 'Last tick ' + clock(feed.lastTickTs) : 'No ticks recorded'}</small></h2>
      {symbols.length ? <ul>{symbols.map(s => <li key={s}>{String(s).replace('NSE_EQ|', '')}
        {missing.includes(s) && <strong> · No price</strong>}</li>)}</ul>
        : <p>{count ? 'Instrument names unavailable.' : 'No active subscriptions.'}</p>}
      {feed.lastError && <p role="alert">Last feed error · {String(feed.lastError)}</p>}
    </section>
    {dataGaps.length > 0 && <section className="card diag-panel">
      <h2><AlertTriangle size={17}/>Missing history <small>{dataGaps.length} excluded from signals</small></h2>
      <ul>{dataGaps.map(g => <li key={g.symbol}>{g.symbol} · {g.reason === 'INSUFFICIENT_HISTORY'
        ? (g.bars ?? 0) + ' bars' : (g.reason || 'Unknown').toLowerCase().replaceAll('_', ' ')}</li>)}</ul>
    </section>}
  </>;
}

export default function Diagnostics() {
  const { status } = useWS();
  const [snapshot, setSnapshot] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const load = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const start = performance.now();
    try {
      const { data } = await liveAPI.diagnostics();
      if (!data?.provider) throw new Error('Missing diagnostics');
      setSnapshot({ diag: data, latency: Math.round(performance.now() - start), updated: new Date() });
      setFailed(false);
    } catch { setFailed(true); }
    finally { pending.current = false; setBusy(false); }
  }, []);
  useEffect(() => {
    const check = () => { if (!document.hidden) load(); };
    check();
    const timer = setInterval(check, 5000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [load]);

  return <AppShell><main className="page-content"><div className="diagnostic-report">
    <DeskHeader icon={Activity} title="Market Data Diagnostics" subtitle="Automatic checks every 5 seconds" refresh={load} busy={busy}>
      {snapshot && <span className="review-time">Last response {clock(snapshot.updated)}</span>}
    </DeskHeader>
    {failed && <div className="journal-error" role="alert">Diagnostics unavailable. {snapshot && 'Showing the last successful response.'}</div>}
    {!snapshot && !failed && <ReviewState loading title="Checking connections…" />}
    {snapshot && <Report {...snapshot} socket={status} failed={failed}/>}
  </div></main></AppShell>;
}
