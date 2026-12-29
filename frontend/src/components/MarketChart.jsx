import { useEffect, useState } from 'react';
import { CandlestickChart, ChartLine, RefreshCw } from 'lucide-react';
import { marketAPI } from '../services/api';

const format = n => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tone = n => n >= 0 ? 'var(--green)' : 'var(--red)';

function Plot({ bars, line }) {
  const [cursor, setCursor] = useState(null);
  const [average, setAverage] = useState(false);
  const max = Math.max(...bars.map(b => b.h));
  const min = Math.min(...bars.map(b => b.l));
  const volume = Math.max(1, ...bars.map(b => b.v));
  const y = n => 265 - (n - min) / (max - min || 1) * 238;
  const step = 800 / bars.length;
  const x = i => step * (i + .5);
  const last = bars.at(-1);
  const active = bars[cursor] || last;
  const showAverage = average && bars.length >= 9;
  const means = showAverage ? bars.map((_,i) => i < 8 ? null :
    bars.slice(i-8,i+1).reduce((sum,b)=>sum+b.c,0)/9) : [];
  const mean = means[bars.indexOf(active)];
  const color = tone(last.c - last.o);
  const ticks = max === min ? [] : Array.from({ length: 6 }, (_, i) => min + (max - min) * i / 5);
  const columns = bars[0].label.length > 6 ? 4 : 6;
  const labels = bars.map((_, i) => i).filter(i => i % Math.ceil(bars.length / columns) === 0);
  return <>
    <div className="ohlc">
      {['o','h','l','c'].map(k => <span key={k}>{k.toUpperCase()} <b style={{color:tone(active.c-active.o)}}>{format(active[k])}</b></span>)}
      <span>Vol <b>{active.v.toLocaleString('en-IN',{notation:'compact'})}</b></span>
      {bars.length >= 9 && <button className="ma-toggle" aria-pressed={showAverage}
        title="9-bar simple moving average" onClick={()=>setAverage(!average)}>
        SMA 9 {showAverage && (mean == null ? '—' : format(mean))}
      </button>}
    </div>
    <div className="plot" tabIndex={0} role="slider" aria-label="Inspect price history"
      aria-valuemin={1} aria-valuemax={bars.length} aria-valuenow={bars.indexOf(active)+1}
      aria-valuetext={`${active.t} Open ${format(active.o)} High ${format(active.h)} Low ${format(active.l)} Close ${format(active.c)} Volume ${active.v}`}
      onBlur={()=>setCursor(null)}
      onKeyDown={event=>{
        const i = bars.indexOf(active);
        const targets = {ArrowLeft:i-1,ArrowRight:i+1,ArrowDown:i-1,ArrowUp:i+1,Home:0,End:bars.length-1};
        if (!Object.hasOwn(targets,event.key)) return;
        event.preventDefault();
        setCursor(Math.min(bars.length-1,Math.max(0,targets[event.key])));
      }} onPointerLeave={() => setCursor(null)} onPointerMove={e => {
      const box = e.currentTarget.getBoundingClientRect();
      setCursor(Math.floor((e.clientX - box.left) / box.width * bars.length));
    }}>
      <svg viewBox="0 0 800 350" preserveAspectRatio="none" aria-label="Price and volume history" role="img">
        <g stroke="var(--border)" strokeWidth=".8">
          {ticks.map((n,i) => <path key={i} d={`M0 ${y(n)}h800`}/>)}
          {labels.map(i => <path key={i} d={`M${x(i)} 0v350`}/>)}
        </g>
        {bars.map(({o,h,l,c,v},i) => <g key={i} fill={tone(c-o)}>
          <rect x={x(i)-step*.34} y={350-v/volume*62} width={step*.68} height={v/volume*62} opacity=".42"/>
          {!line && <>
            <path d={`M${x(i)} ${y(h)}V${y(l)}`} stroke={tone(c-o)} strokeWidth="1.25"/>
            <rect x={x(i)-step*.34} width={step*.68} y={Math.min(y(o),y(c))} height={Math.max(1.6,Math.abs(y(c)-y(o)))} rx=".8"/>
          </>}
        </g>)}
        {line && <polyline points={bars.map((b,i)=>[x(i),y(b.c)].join(',')).join(' ')} fill="none" stroke="var(--cyan)" strokeWidth="2"/>}
        {showAverage && <polyline points={means.slice(8).map((m,i)=>[x(i+8),y(m)].join(',')).join(' ')}
          stroke="var(--ma)" strokeWidth="1.8" fill="none" vectorEffect="non-scaling-stroke"/>}
        <path d={`M0 ${y(last.c)}h800`} stroke={color} strokeDasharray="4 4"/>
        {bars[cursor] && <path d={`M${x(cursor)} 0v350 M0 ${y(active.c)}h800`} stroke="var(--text-secondary)" strokeDasharray="3 5"/>}
      </svg>
      {ticks.map((v,i) => Math.abs(y(v)-y(last.c))>22 && <span key={i} style={{top:y(v)/3.5+'%'}}>{format(v)}</span>)}
      <span className="last-price" style={{top:y(last.c)/3.5+'%',background:color}}>{format(last.c)}</span>
      {labels.map(i => <small key={i} style={{left:x(i)/8+'%'}}>{bars[i].label}</small>)}
      {bars[cursor] && <em style={{left:x(cursor)/8+'%'}}>{active.t}</em>}
    </div>
  </>;
}

export function MarketChart({ name, exchange, bars, children, status }) {
  const [line,setLine] = useState(false);
  const Toggle = line ? CandlestickChart : ChartLine;
  const last = bars.at(-1);
  const change = last && last.c - bars[0].o;
  return <section className="market-chart">
    <div className="chart-head">
      <strong>{name}</strong><span>{exchange}</span>
      <div className="chart-tools">{children}
        <button onClick={()=>setLine(!line)} aria-label={line?'Show candles':'Show line chart'}><Toggle size={17}/></button>
      </div>
    </div>
    {last ? <>
      <div className="chart-quote">{format(last.c)}
        <span style={{color:tone(change)}}>{change>=0?'+':''}{format(change)} ({(100*change/bars[0].o).toFixed(2)}%)</span>
      </div>
      <Plot bars={bars} line={line}/>
      <div className="chart-caption">{status}</div>
    </> : <div className="chart-empty">{status}</div>}
  </section>;
}

async function loadHistory(symbol) {
  const response = await marketAPI.getCandles(symbol, { interval: '30minute', days: 20 }).catch(() => null);
  const unique = new Map((response?.data?.candles || []).map(b => [b.t, b]));
  if (unique.size) {
    const bars = [...unique.values()].map(b => ({
      ...b,
      label: b.t.slice(5, 10).replace('-', '/') + ' ' + b.t.slice(11, 16),
      t: b.t.slice(0, 16).replace('T', ' '),
    }));
    return { bars, source: 'Upstox · 30 min candles', through: bars.at(-1).t + ' IST' };
  }

  const { data } = await marketAPI.getStoredPrices(symbol, 130);
  const bars = (data.data || []).map(row => ({
    o: +row.open, h: +row.high, l: +row.low, c: +row.close, v: +row.volume || 0,
    t: String(row.date).slice(0, 10), label: String(row.date).slice(5, 10),
  })).filter(b => [b.o,b.h,b.l,b.c].every(n => Number.isFinite(n) && n > 0));
  return { bars, source: 'Stored daily candles', through: bars.at(-1)?.t };
}

export function WatchChart({ symbol }) {
  const [count, setCount] = useState(65);
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    loadHistory(symbol)
      .then(history => { if (current) setResult(history); })
      .catch(() => { if (current) setResult({ bars: [] }); });
    return () => { current = false; };
  }, [symbol, refresh]);

  const bars = result?.bars.slice(-count) || [];
  let status = 'Loading price history…';
  if (result) {
    status = bars.length
      ? `${result.source} · ${bars.length} bars · Through ${result.through}`
      : 'No candles available. Check your Upstox connection or select another stock.';
  }

  return (
    <MarketChart name={symbol} exchange="NSE" bars={bars} status={status}>
      {[26,65,130].map(n => (
        <button key={n} aria-pressed={count === n} onClick={() => setCount(n)}>{n} bars</button>
      ))}
      <button aria-label="Refresh chart" onClick={() => { setResult(null); setRefresh(refresh + 1); }}>
        <RefreshCw size={15}/>
      </button>
    </MarketChart>
  );
}
