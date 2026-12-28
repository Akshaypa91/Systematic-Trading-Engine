import { useState } from 'react';
import { ArrowDownUp, ChartPie } from 'lucide-react';
import DataTable from './ui/DataTable';
import { inr, inrCompact, pct, price, colorOf } from '../utils/format';

const colors = ['var(--cyan)', '#629afc', '#ad8afa', '#f3ac55', '#ed7396', '#8898ad'];

function Allocation({ rows, total }) {
  const [group, setGroup] = useState('Stock');
  const weights = new Map();
  for (const row of rows) {
    const label = group === 'Stock' ? row.symbol : row.sector || 'Other';
    weights.set(label, (weights.get(label) || 0) + row.currentValue);
  }
  const sorted = [...weights].sort((a,b) => b[1] - a[1]);
  const slices = sorted.length > 6
    ? [...sorted.slice(0,5), ['Remaining', sorted.slice(5).reduce((sum, [,v]) => sum + v, 0)]]
    : sorted;
  let offset = 0;
  const segments = slices.map(([label, value], i) => {
    const start = offset;
    offset += value / total * 100;
    return { label, value, start, end: offset, color: colors[i] };
  });
  return <div className="allocation-view">
    <div className="holdings-title">
      <h3><ChartPie size={17}/> Allocation</h3>
      <div className="desk-switch" role="group" aria-label="Group allocation">
        {['Stock','Sector'].map(key => <button type="button" key={key}
          aria-pressed={group === key} onClick={() => setGroup(key)}>{key}</button>)}
      </div>
    </div>
    <div className="allocation-body">
      <div className="allocation-ring" aria-hidden="true" style={{
        background: 'conic-gradient(' + segments.map(s => s.color+' '+s.start+'% '+s.end+'%').join(',') + ')'
      }}><div>Market value<strong>{inrCompact(total)}</strong></div></div>
      <ul>{segments.map(({label, value, color},i) =>
        <li key={i}><i style={{background:color}}/><span>{label}</span>
          <span>{inrCompact(value)}</span><b>{(100*value/total).toFixed(1)}%</b></li>)}</ul>
    </div>
  </div>;
}

function gain(value) {
  return <span style={{color:colorOf(value)}}>{inr(value,{sign:true,decimals:2})}</span>;
}

export default function Holdings({rows}) {
  const total = rows.reduce((sum,row) => sum + row.currentValue, 0);
  const columns = [
    {key:'symbol', label:'Stock', render:r => <strong>{r.symbol}</strong>},
    {key:'qty', label:'Qty', align:'right'},
    {key:'avgPrice', label:'Avg cost', align:'right', render:r=>price(r.avgPrice)},
    {key:'ltp', label:'Last price', align:'right', render:r=>price(r.ltp)},
    {key:'currentValue', label:'Value', align:'right', render:r=>price(r.currentValue)},
    {key:'todayGain', label:'Today', align:'right', render:r=>gain(r.todayGain)},
    {key:'totalGain', label:'Total P&L', align:'right', render:r=>gain(r.totalGain)},
    {key:'returnPct', label:'Return', align:'right', render:r=>pct(r.returnPct)},
  ];
  return <div className="holdings">
    {total > 0 && rows.every(r=>r.currentValue >= 0) && <Allocation total={total} rows={rows}/>}
    <div className="holdings-title"><h3>Holdings ({rows.length})</h3><span><ArrowDownUp size={13}/> Sort by column</span></div>
    <DataTable sortable pageSize={8} defaultSort={{key:'currentValue',dir:'desc'}}
      columns={columns} rowKey={r=>r.symbol}
      rows={rows.map(r=>({...r,returnPct:r.invested>0 ? r.totalGain/r.invested*100 : null}))}/>
  </div>;
}
