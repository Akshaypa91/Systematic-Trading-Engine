import { useState } from 'react';
import { AreaChart, Area, ResponsiveContainer, CartesianGrid, XAxis, YAxis, Tooltip } from 'recharts';
import { pct } from '../utils/format';

const currency = v=>v==null?'—':Number(v).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
const dateLabel=(t,opts)=>new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',...opts});
const date=t=>dateLabel(t,{day:'numeric',month:'short'});
const clock=t=>dateLabel(t,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const tick={fill:'var(--text-muted)',fontSize:11};
const tip={background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:8,fontSize:13};

export default function Curve({points}) {
  const [mode,setMode]=useState('equity');
  const loss=mode==='drawdown';
  const color=loss?'var(--red)':'var(--cyan)';
  const singleDay=points.length && date(points[0].t)===date(points.at(-1).t);
  return <section className="card performance-panel">
    <div className="research-tools"><h2>Performance</h2><div className="order-tabs">
      {['equity','drawdown'].map(k=><button key={k} aria-pressed={mode===k} onClick={()=>setMode(k)}>{k}</button>)}
    </div></div>
    {points.length<2?<div className="book-empty">Waiting for two equity samples</div>:
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={points} margin={{top:14,right:25,bottom:0,left:0}}>
          <defs><linearGradient id="performance-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.22}/><stop offset="100%" stopColor={color} stopOpacity={0.01}/>
          </linearGradient></defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4"/>
          <XAxis dataKey="t" type="number" domain={['dataMin','dataMax']} tickFormatter={singleDay?clock:t=>date(t)+' '+clock(t).slice(0,5)} minTickGap={35} tick={tick} tickLine={false} axisLine={false}/>
          <YAxis width={80} tick={tick} tickLine={false} axisLine={false} domain={loss?['auto',0]:['auto','auto']}
            tickFormatter={n=>loss?n+'%':currency(n)}/>
          <Tooltip contentStyle={tip} labelFormatter={t=>date(t)+' · '+clock(t)+' IST'} formatter={v=>[loss?pct(v):currency(v),loss?'Drawdown':'Equity']}/>
          <Area type="linear" dataKey={mode} stroke={color} strokeWidth={2} fill="url(#performance-fill)" isAnimationActive={false}/>
        </AreaChart>
      </ResponsiveContainer>}
    <p className="research-hint">Recorded equity samples · IST · {points.length} observations</p>
  </section>;
}
