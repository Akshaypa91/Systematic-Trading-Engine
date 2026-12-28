import { useState } from 'react';
import { Check, Settings2, X } from 'lucide-react';
import SymbolInput from './SymbolInput';

export default function WatchlistEditor({symbols, onSave}) {
  const [draft, setDraft] = useState(null);
  const [query, setQuery] = useState('');
  if (!draft) return <button className="nb-icon-btn" title="Edit watchlist" aria-label="Edit watchlist"
    onClick={()=>setDraft(symbols)}><Settings2 size={16}/></button>;

  function add(symbol) {
    if (!draft.includes(symbol)) setDraft([...draft, symbol]);
    setQuery('');
  }
  return <div className="watch-editor">
    <div className="ui-between">
      <strong>Edit watchlist ({draft.length}/20)</strong>
      <button aria-label="Cancel changes" className="nb-icon-btn" onClick={()=>{setDraft(null);setQuery('')}}><X size={16}/></button>
    </div>
    <SymbolInput value={query} onChange={setQuery} onSelect={add} disabled={draft.length>=20} placeholder="Find a stock"/>
    <div className="watch-chips">{draft.map(symbol=>
      <button key={symbol} aria-label={'Remove '+symbol} onClick={()=>setDraft(draft.filter(s=>s!==symbol))}>{symbol}<X size={13}/></button>
    )}</div>
    <button className="watch-save" disabled={!draft.length} onClick={()=>{onSave(draft);setDraft(null);setQuery('')}}>
      <Check size={15}/> Save watchlist
    </button>
  </div>;
}
