import { Layers, TrendingUp, TrendingDown, Minus, Search } from 'lucide-react';

import { percent } from '../utils/research.mjs';

export function ResearchFilters({ rows, value, onChange, candidates=false }) {
  const tabs = [
    ['ALL', candidates?'Stocks ranked':'Tracked stocks', Layers, 'cyan'],
    ['BUY', candidates?'Buy candidates':'Buy', TrendingUp, 'green'],
    ['SELL', candidates?'Sell candidates':'Sell', TrendingDown, 'red'],
    ['HOLD', candidates?'Neutral':'Hold', Minus, 'text-secondary'],
  ];
  return <div className="research-counts">
    {tabs.map(([key,label,_Icon,color])=>
      <button key={key} aria-pressed={value===key} onClick={()=>onChange(key)} style={{'--tone':'var(--'+color+')'}}>
        <_Icon size={18}/><span>{label}</span><strong>{key==='ALL'?rows.length:rows.filter(r=>r.signal===key).length}</strong>
      </button>)}
  </div>;
}

export function ResearchSearch({value,onChange}) {
  return <label className="order-search"><Search size={15}/><input type="search" aria-label="Filter symbols" placeholder="Filter symbols" value={value} onChange={e=>onChange(e.target.value)}/></label>;
}

export function Strength({value}) {
  if(value==null) return '—';
  return <span className="strength"><i><span style={{width:percent(value)}}/></i>{percent(value)}</span>;
}

export function Direction({value,neutral='Hold'}) {
  const labels = {BUY:'Buy', SELL:'Sell', HOLD:neutral, MIXED:'Mixed'};
  return <span className="direction" data-side={value}>{labels[value] || '—'}</span>;
}
