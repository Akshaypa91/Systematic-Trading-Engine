import { useState, useEffect } from 'react';
import AppShell from '../components/AppShell';
import { screenerAPI, signalAPI } from '../services/api';
import { useNavigate } from 'react-router-dom';

import {
  Filter, TrendingUp, TrendingDown, Minus,
  SlidersHorizontal, X, Play, Zap
} from 'lucide-react';
import { AreaChart, Area, ResponsiveContainer, Tooltip, YAxis } from 'recharts';

import DeskHeader from '../components/DeskHeader';
import DataTable from '../components/ui/DataTable';
import { ResearchFilters, ResearchSearch, Direction, Strength } from '../components/Research';
import { candidate, money, percent } from '../utils/research.mjs';

function SignalChip({ signal, size = 'sm' }) {
  const map = {
    BUY:  { bg: 'color-mix(in srgb, var(--green) 12%, transparent)', border: 'color-mix(in srgb, var(--green) 30%, transparent)',  color: 'var(--green)', icon: TrendingUp },
    SELL: { bg: 'color-mix(in srgb, var(--red) 12%, transparent)',  border: 'color-mix(in srgb, var(--red) 30%, transparent)',  color: 'var(--red)',   icon: TrendingDown },
    HOLD: { bg: 'color-mix(in srgb, var(--amber) 12%, transparent)', border: 'color-mix(in srgb, var(--amber) 30%, transparent)', color: 'var(--amber)', icon: Minus },
  };
  const c = map[signal] || map.HOLD;
  const Icon = c.icon;
  const pad = size === 'lg' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded font-mono font-semibold ${pad}`}
      style={{ background: c.bg, border: `1px solid ${c.border}`, color: c.color }}>
      <Icon size={size === 'lg' ? 13 : 10} />{signal}
    </span>
  );
}

function MiniSparkline({ data }) {
  if (!data?.length) return (
    <div style={{ height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ color: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--font-mono)' }}>No history yet</span>
    </div>
  );
  const min = Math.min(...data), max = Math.max(...data);
  const isUp = data[data.length - 1] >= data[0];
  const color = isUp ? 'var(--green)' : 'var(--red)';
  return (
    <div style={{ width: '100%', height: 50 }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data.map((v, i) => ({ i, v }))} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="spkGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%"  stopColor={color} stopOpacity={0.3} />
              <stop offset="95%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis domain={[min * 0.99, max * 1.01]} hide />
          <Tooltip formatter={v => [`₹${Number(v).toFixed(2)}`, '']}
            contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 4, fontSize: 10, fontFamily: 'var(--font-mono)' }} />
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.5} fill="url(#spkGrad)" dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function StatBlock({ label, value, color }) {
  return (
    <div className="p-3 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
      <div className="text-xs font-mono mb-1" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="text-sm font-bold font-mono" style={{ color: color || 'var(--text-primary)' }}>{value ?? '—'}</div>
    </div>
  );
}

function DetailPanel({ row, onClose, onBacktest }) {
  const [signal,  setSignal]  = useState(null);
  const [sigLoad, setSigLoad] = useState(false);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    if (!row) return;
    setSignal(null); setHistory([]);
    setSigLoad(true);
    signalAPI.get(row.symbol)
      .then(r => setSignal(r.data))
      .catch(() => {})
      .finally(() => setSigLoad(false));
    signalAPI.history(row.symbol, 30)
      .then(r => {
        const prices = (r.data.data || []).map(s => s.price_at_signal).filter(Boolean).reverse();
        setHistory(prices);
      }).catch(() => {});
  }, [row]);

  if (!row) return null;
  const score      = row.compositeScore ?? 0;
  const scoreColor = score > 0.6 ? 'var(--green)' : score > 0.4 ? 'var(--amber)' : 'var(--red)';

  return (
    <>
    <button className="scr-backdrop" onClick={onClose} aria-label="Close details" tabIndex={-1} />
    <div className="scr-panel" role="dialog" aria-label={`${row.symbol} details`}>
      <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--border)' }}>
        <div>
          <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{row.symbol}</div>
          <div className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>NSE · Equity</div>
        </div>
        <button aria-label="Close panel" onClick={onClose} className="p-1.5 rounded"
          style={{ color: 'var(--text-muted)' }}
          onMouseEnter={e => e.currentTarget.style.color = 'var(--red)'}
          onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between">
          <span className="book-note">Strategy signal</span>
          {sigLoad
            ? <div className="skeleton rounded" style={{ width: 72, height: 28, background: 'var(--border)' }} />
            : <SignalChip signal={signal?.signal || 'Unavailable'} size="lg" />}
          <div className="text-right">
            <div className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>Score</div>
            <div className="text-xl font-bold font-mono" style={{ color: scoreColor }}>{(score * 100).toFixed(1)}%</div>
          </div>
        </div>

        <div className="p-3 rounded-lg" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="flex justify-between mb-2">
            <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>SIGNAL HISTORY</span>
            {row.lastPrice && <span className="text-xs font-mono font-bold" style={{ color: 'var(--text-primary)' }}>₹{Number(row.lastPrice).toLocaleString('en-IN')}</span>}
          </div>
          <MiniSparkline data={history} />
        </div>

        {signal?.confidence != null && (
          <div>
            <div className="flex justify-between text-xs font-mono mb-1">
              <span style={{ color: 'var(--text-muted)' }}>Confidence</span>
              <span style={{ color: 'var(--cyan)' }}>{Math.round(signal.confidence * 100)}%</span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border)' }}>
              <div className="h-full rounded-full" style={{ width: `${signal.confidence * 100}%`, background: 'var(--cyan)', transition: 'width 0.5s' }} />
            </div>
          </div>
        )}

        <div>
          <div className="text-xs font-mono mb-2 uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Factor Scores</div>
          <div className="grid grid-cols-3 gap-2">
            <StatBlock label="Momentum"   value={row.momentumScore  != null ? (row.momentumScore  * 100).toFixed(1) + '%' : '—'} />
            <StatBlock label="Volatility" value={row.volatilityScore != null ? (row.volatilityScore * 100).toFixed(1) + '%' : '—'} />
            <StatBlock label="Mean Rev."  value={row.mrScore         != null ? (row.mrScore         * 100).toFixed(1) + '%' : '—'} />
          </div>
        </div>

        <div>
          <div className="text-xs font-mono mb-2 uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Technicals</div>
          <div className="grid grid-cols-2 gap-2">
            <StatBlock label="RSI (14)"
              value={row.rsi != null ? Number(row.rsi).toFixed(1) : '—'}
              color={row.rsi > 70 ? 'var(--red)' : row.rsi < 30 ? 'var(--green)' : 'var(--text-primary)'} />
            <StatBlock label="Z-Score"
              value={(signal?.zScore ?? row.zScore) != null ? Number(signal?.zScore ?? row.zScore).toFixed(3) : '—'}
              color={Math.abs(signal?.zScore ?? row.zScore ?? 0) > 1.5 ? 'var(--amber)' : 'var(--text-primary)'} />
            <StatBlock label="MA Fast" value={(signal?.maFast ?? row.maFast) != null ? `₹${Number(signal?.maFast ?? row.maFast).toFixed(0)}` : '—'} />
            <StatBlock label="MA Slow" value={(signal?.maSlow ?? row.maSlow) != null ? `₹${Number(signal?.maSlow ?? row.maSlow).toFixed(0)}` : '—'} />
          </div>
        </div>

        {row.rsi != null && (
          <div className="p-3 rounded-lg text-xs font-mono"
            style={{
              background: row.rsi > 70 ? 'color-mix(in srgb, var(--red) 8%, transparent)' : row.rsi < 30 ? 'color-mix(in srgb, var(--green) 8%, transparent)' : 'var(--bg-card)',
              border: `1px solid ${row.rsi > 70 ? 'color-mix(in srgb, var(--red) 30%, transparent)' : row.rsi < 30 ? 'color-mix(in srgb, var(--green) 30%, transparent)' : 'var(--border)'}`,
              color: row.rsi > 70 ? 'var(--red)' : row.rsi < 30 ? 'var(--green)' : 'var(--text-muted)',
            }}>
            {row.rsi > 70 ? 'RSI above 70' : row.rsi < 30 ? 'RSI below 30' : 'RSI in neutral zone (30–70)'}
          </div>
        )}

        <div className="flex flex-col gap-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
          <button onClick={() => onBacktest(row.symbol)}
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg text-sm font-semibold transition-all"
            style={{ background: 'color-mix(in srgb, var(--cyan) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--cyan) 40%, transparent)', color: 'var(--cyan)' }}
            onMouseEnter={e => e.currentTarget.style.background = 'color-mix(in srgb, var(--cyan) 20%, transparent)'}
            onMouseLeave={e => e.currentTarget.style.background = 'color-mix(in srgb, var(--cyan) 12%, transparent)'}>
            <Play size={13} /> Backtest {row.symbol}
          </button>
          <button
            onClick={() => { setSigLoad(true); signalAPI.get(row.symbol).then(r => setSignal(r.data)).catch(() => {}).finally(() => setSigLoad(false)); }}
            className="flex items-center justify-center gap-2 w-full py-2 rounded-lg text-xs font-mono transition-all"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
            onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--border-bright)'}
            onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}>
            <Zap size={11} /> {sigLoad ? 'Loading...' : 'Refresh Signal'}
          </button>
        </div>
      </div>
    </div>
    </>
  );
}

const factors = {wMomentum:'Momentum',wVolatility:'Low volatility',wMR:'Mean reversion'};
const defaults = {wMomentum:40,wVolatility:30,wMR:30};

export default function Screener() {
  const navigate=useNavigate();
  const [rows,setRows]=useState([]);
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('ALL');
  const [limit,setLimit]=useState(20);
  const [selected,setSelected]=useState(null);
  const [editing,setEditing]=useState(false);
  const [weights,setWeights]=useState(defaults);
  const [applied,setApplied]=useState(defaults);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const sum=Object.values(weights).reduce((a,b)=>a+b,0);
  useEffect(()=>{
    let current=true;
    setBusy(true);
    setError('');
    setSelected(null);
    const params=Object.fromEntries(Object.entries(applied).map(([key,v])=>[key,v/100]));
    screenerAPI.run({...params,topN:50,filter:'ALL'}).then(({data})=>{
      if(current) setRows(data.data.map(r=>({...r,signal:candidate(r)})));
    }).catch(()=>{if(current){setRows([]);setError('Could not load rankings. Refresh to retry.')} })
      .finally(()=>{if(current)setBusy(false)});
    return ()=>{current=false};
  },[applied]);
  useEffect(()=>{
    const close=e=>{if(e.key==='Escape')setSelected(null)};
    window.addEventListener('keydown',close);
    return ()=>window.removeEventListener('keydown',close);
  },[]);
  const matches=rows.filter(r=>(filter==='ALL'||r.signal===filter) && r.symbol.includes(query.trim().toUpperCase()));
  const columns=[
    {key:'rank',label:'#'},
    {key:'symbol',label:'Symbol',render:r=><button className="research-symbol" onClick={()=>setSelected(r)}>{r.symbol}</button>},
    {key:'lastPrice',label:'Last close',align:'right',render:r=>money(r.lastPrice)},
    {key:'signal',label:'Screen',render:r=><Direction value={r.signal} neutral="Neutral"/>},
    {key:'compositeScore',label:'Score',render:r=><Strength value={r.compositeScore}/>},
    ...[['momentumScore','Momentum'],['volatilityScore','Volatility'],['mrScore','Mean rev.']].map(([key,label])=>({key,label,align:'right',render:r=>percent(r[key])})),
    {key:'rsi',label:'RSI (14)',align:'right',render:r=>r.rsi?.toFixed(1)??'—'},
    {key:'zScore',label:'Z-score',align:'right',render:r=>r.zScore?.toFixed(2)??'—'},
  ];
  return <AppShell><main className="page-content research">
    <DeskHeader title="Stock screener" icon={Filter} subtitle="NIFTY 50 universe · daily close rankings" refresh={()=>setApplied({...applied})} busy={busy}>
      <button className="btn" aria-expanded={editing} onClick={()=>setEditing(!editing)}><SlidersHorizontal size={15}/>Weights</button>
    </DeskHeader>
    {editing && <div className="card weight-editor">
      {Object.entries(factors).map(([k,label])=><label key={k}>{label} · {weights[k]}%
        <input type="range" min="0" max="100" step="5" value={weights[k]} onChange={e=>setWeights({...weights,[k]:+e.target.value})}/></label>)}
      <button className="btn" onClick={()=>setWeights(defaults)}>Reset</button>
      <button className="btn btn-primary" disabled={sum!==100||busy} onClick={()=>{setApplied({...weights});setEditing(false)}}>{sum===100?'Apply weights':'Total '+sum+'% · need 100%'}</button>
    </div>}
    {error && <div role="alert" className="book-warning">{error}</div>}
    <ResearchFilters candidates rows={rows} value={filter} onChange={setFilter}/>
    <section className="card research-table">
      <div className="research-tools">
        <ResearchSearch value={query} onChange={setQuery}/>
        <span>{Math.min(limit,matches.length)} of {matches.length} matches</span>
        <select value={limit} aria-label="Result limit" onChange={e=>setLimit(+e.target.value)}>{[10,20,30,50].map(n=><option key={n} value={n}>Top {n}</option>)}</select>
      </div>
      <DataTable rows={matches.slice(0,limit)} columns={columns} sortable rowKey={r=>r.symbol} loading={busy} onRowClick={setSelected}
        empty={<div className="book-empty">{error?'Rankings unavailable':rows.length?'No matching stocks':'Insufficient price history'}</div>}/>
      <p>Buy candidates have RSI below 35 or Z-score below −1.5. Sell candidates have RSI above 65 or Z-score above 1.5. Mixed rows meet both rules. Select a stock for its strategy signal.</p>
    </section>
    {selected && <DetailPanel key={selected.symbol} row={selected} onClose={()=>setSelected(null)} onBacktest={sym=>navigate('/backtest?symbol='+encodeURIComponent(sym))}/>}
  </main></AppShell>;
}
