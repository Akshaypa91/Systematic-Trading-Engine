import Curve from '../components/PerformanceCurve';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChartNoAxesColumn } from 'lucide-react';
import { ResponsiveContainer, XAxis, YAxis, Tooltip, BarChart, Bar, Cell, PieChart, Pie } from 'recharts';
import AppShell from '../components/AppShell';
import DeskHeader from '../components/DeskHeader';
import { simAPI } from '../services/api';
import { performance } from '../utils/research.mjs';
import { pct } from '../utils/format';

const currency = v=>v==null?'—':Number(v).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
const signed = v=>v==null||v===0?'inherit':v>0?'var(--green)':'var(--red)';
const colors=['var(--cyan)','#6488db','#a275d6','#d69742','#55a8bf'];
const dateLabel=(t,opts)=>new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',...opts});
const date=t=>dateLabel(t,{day:'numeric',month:'short'});
const clock=t=>dateLabel(t,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const tick={fill:'var(--text-muted)',fontSize:11};
const tip={background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:8,fontSize:13};

export default function Analytics() {
  const [portfolio,setPortfolio]=useState(null);
  const [samples,setSamples]=useState([]);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const request=useRef(0);
  const load=useCallback(async()=>{
    const id=++request.current;
    setBusy(true);
    try {
      // Portfolio reads record a new sample. Fetch the curve afterwards.
      const {data}=await simAPI.getPortfolio();
      if(id!==request.current)return;
      setPortfolio(data.data?.initialized?data.data:null);
      setSamples([]);
      setError('');
      if(!data.data?.initialized)return;
      const curve=await simAPI.getEquity().catch(()=>null);
      if(id!==request.current)return;
      if(curve)setSamples(curve.data.data||[]);
      else setError('Equity history unavailable. Current balances are shown.');
    } catch {
      if(id===request.current)setError('Portfolio refresh failed. Previous values may be stale.');
    } finally {if(id===request.current)setBusy(false)}
  },[]);
  useEffect(()=>{load()},[load]);
  const {curve,returns,drawdown}=performance(samples);
  const p=portfolio;
  const wins=returns.filter(r=>r.change>0).length;
  const allocations=Object.entries(p?.positions||{}).map(([name,pos])=>({name,value:pos.currentValue})).sort((a,b)=>b.value-a.value);
  const count=allocations.length;
  if(p)allocations.push({name:'Cash',value:p.capital});
  const metrics=p?[
    ['Current equity',currency(p.totalValue),'Started at '+currency(p.initialCapital)],
    ['Total return',pct(p.totalPnLPct),currency(p.totalPnL)+' P&L',p.totalPnL],
    ['Open P&L',currency(p.unrealizedPnL),count+' open position'+(count===1?'':'s'),p.unrealizedPnL],
    ['Realized P&L',currency(p.realizedPnL),'Net of open P&L',p.realizedPnL],
    ['Max drawdown',pct(drawdown),'Sampled peak to trough',drawdown],
    ['Positive days',returns.length?wins+' / '+returns.length:'—','Recorded day changes'],
  ]:[];
  return <AppShell><main className="page-content research">
    <DeskHeader title="Portfolio analytics" icon={ChartNoAxesColumn} subtitle="Paper account · performance and allocation" refresh={load} busy={busy}>
      {p?.pricesAt && <span className="book-note">Updated {clock(p.pricesAt)} IST</span>}
    </DeskHeader>
    {error && <div role="alert" className="book-warning">{error}</div>}
    {p?.estimatedSymbols?.length>0 && <div className="book-warning">Estimated values for {p.estimatedSymbols.join(', ')}. Estimates are excluded from the curve.</div>}
    {!p ? <div className="card book-empty">{busy?'Loading portfolio…':error?'Portfolio unavailable':<Link to="/trade">Set up your paper portfolio →</Link>}</div> : <>
      <section className="card analytics-metrics">{metrics.map(([label,value,sub,amount])=>
        <div key={label}><span>{label}</span><strong style={{color:signed(amount)}}>{value}</strong><small>{sub}</small></div>)}</section>
      <div className="research-split">
        <Curve points={curve}/>
        <section className="card performance-panel">
          <h2>Allocation</h2>
          <div className="allocation-chart">
            <PieChart width={168} height={168}><Pie data={allocations} dataKey="value" innerRadius={58} outerRadius={78} stroke="var(--bg-card)" isAnimationActive={false}>
              {allocations.map((a,i)=><Cell key={a.name} fill={colors[i%colors.length]}/>)}
            </Pie></PieChart>
            <strong>{p.totalValue>0?Math.round(100*p.positionsValue/p.totalValue)+'%':'—'}<small>Invested</small></strong>
          </div>
          <div className="allocation-rows">{allocations.map((a,i)=><div key={a.name}><i style={{background:colors[i%colors.length]}}/>{a.name}<b>{currency(a.value)}</b><span>{p.totalValue>0?(a.value/p.totalValue*100).toFixed(1)+'%':'—'}</span></div>)}</div>
        </section>
      </div>
      <section className="card performance-panel">
        <h2>Daily returns</h2>
        <p className="research-hint">{returns.length?'Change between the last samples of consecutive recorded dates · up to 30 changes':'Daily comparisons need samples from two different dates in IST.'}</p>
        {!!returns.length && <ResponsiveContainer width="100%" height={180}><BarChart data={returns}>
          <XAxis dataKey="t" tickFormatter={date} tick={tick}/><YAxis tick={tick} tickFormatter={v=>v+'%'}/>
          <Tooltip contentStyle={tip} labelFormatter={date} formatter={v=>[pct(v),'Return']}/>
          <Bar dataKey="change" maxBarSize={32}>{returns.map(r=><Cell key={r.t} fill={signed(r.change)}/>)}</Bar>
        </BarChart></ResponsiveContainer>}
      </section>
    </>}
  </main></AppShell>;
}
