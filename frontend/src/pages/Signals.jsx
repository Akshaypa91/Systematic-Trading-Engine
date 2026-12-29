import { money, signalSource } from '../utils/research.mjs';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Radio, X, Plus, LayoutGrid, List } from 'lucide-react';
import AppShell from '../components/AppShell';
import DeskHeader from '../components/DeskHeader';
import SignalCard from '../components/SignalCard';
import DataTable from '../components/ui/DataTable';
import { ResearchFilters, ResearchSearch, Direction, Strength } from '../components/Research';
import { useWS } from '../context/WSContext';
import { simAPI } from '../services/api';

const sources = {LIVE:'Live', SESSION_CLOSED:'Closed', STALE:'Stale', LAST_CLOSE:'Last close', SIM:'Simulated'};
const trend = r => r.sma20 == null || r.sma50 == null ? '—' : r.sma20===r.sma50 ? 'Flat' : r.sma20>r.sma50 ? 'Bullish' : 'Bearish';

export default function Signals() {
  const {status,signals:stream} = useWS();
  const [data,setData] = useState([]);
  const [hidden,setHidden] = useState([]);
  const [filter,setFilter] = useState('ALL');
  const [search,setSearch] = useState('');
  const [cards,setCards] = useState(false);
  const [selected,setSelected] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++revision.current;
    setBusy(true);
    try {
      const res = await simAPI.getSignals();
      if(id===revision.current) {
        setData((res.data.signals || []).map(s=>res.data.status?.running===false && s.source==='LIVE' ? {...s,source:'STALE'} : s));
        setError('');
      }
    } catch {
      if(id===revision.current) setError('Refresh failed. Previous signals may be stale.');
    } finally { if(id===revision.current) setBusy(false); }
  },[]);
  useEffect(()=>{
    refresh();
    const timer=setInterval(refresh,status==='connected'?30000:10000);
    return ()=>clearInterval(timer);
  },[status,refresh]);
  useEffect(()=>{
    if (!stream?.length) return;
    revision.current++;
    setData(stream);
    setBusy(false);
    setError('');
  },[stream]);
  const rows=data.filter(s=>s?.symbol && !hidden.includes(s.symbol))
    .map(s=>({...s,source:error?'STALE':signalSource(s)}));
  const shown=rows.filter(s=>(filter==='ALL'||s.signal===filter) && s.symbol.includes(search.trim().toUpperCase()));
  const active=shown.find(s=>s.symbol===selected) || shown[0];
  const remove=symbol=>setHidden(prev=>[...prev,symbol]);
  const add=symbol=>{
    setHidden(prev=>prev.filter(s=>s!==symbol));
    setFilter('ALL'); setSearch(''); setSelected(symbol);
    setCards(false);
  };
  const inspect=r=>{
    setSelected(r.symbol);
    if(window.matchMedia('(max-width:1320px)').matches) {
      document.querySelector('.research-detail')?.scrollIntoView({block:'center'});
    }
  };
  const columns=[
    {key:'symbol',label:'Symbol',render:r=><button className="research-symbol" aria-pressed={active===r} >{r.symbol}</button>},
    {key:'currentPrice',label:'Price',align:'right',render:r=>money(r.currentPrice)},
    {key:'signal',label:'Signal',render:r=><Direction value={r.signal}/>},
    {key:'confidence',label:'Confidence',render:r=><Strength value={r.confidence}/>},
    {key:'rsi',label:'RSI (14)',align:'right',render:r=>r.rsi==null?'—':Number(r.rsi).toFixed(1)},
    {key:'trend',label:'MA trend',sortValue:trend,render:trend},
    {key:'source',label:'Quote',render:r=>sources[r.source]||'Unavailable'},
  ];
  function detail(s) {
    return <section key={s.symbol} className="research-detail">
      <div><Link to={'/backtest?symbol='+encodeURIComponent(s.symbol)}>Backtest {s.symbol} →</Link>
        <button aria-label={'Hide '+s.symbol} onClick={()=>remove(s.symbol)}><X size={15}/></button>
      </div>
      <SignalCard signal={s}/>
    </section>;
  }
  return <AppShell><main className="page-content research">
    <DeskHeader icon={Radio} title="Signal center" subtitle="RSI, moving averages and Bollinger Bands" refresh={refresh} busy={busy}>
      <span className="book-note">{status==='connected'?'Feed connected':'Polling every 10s'} · {rows.filter(r=>r.source==='LIVE').length} live quotes</span>
    </DeskHeader>
    {error && <div className="book-warning" role="alert">{error}</div>}
    <ResearchFilters rows={rows} value={filter} onChange={setFilter}/>
    <div className="research-tools">
      <ResearchSearch value={search} onChange={setSearch}/>
      <span>{shown.length} shown</span>
      <div className="order-tabs">
        <button aria-pressed={!cards} onClick={()=>setCards(false)}><List size={15}/> Table</button>
        <button aria-pressed={cards} onClick={()=>setCards(true)}><LayoutGrid size={15}/> Cards</button>
      </div>
    </div>
    {hidden.length>0 && <div className="restore-symbols">Hidden {hidden.map(sym=><button key={sym} onClick={()=>add(sym)}><Plus size={13}/>{sym}</button>)}</div>}
    {!shown.length ? <div className="card book-empty">{busy?'Loading signals…':data.length?'No matching symbols':'Waiting for signal data'}
      {data.length ? <button className="btn" onClick={()=>{setFilter('ALL');setSearch('');setHidden([])}}>Show all</button> : <Link to="/live">Check paper engine</Link>}
    </div> : cards ? <div className="signal-tiles">{shown.map(detail)}</div> :
      <div className="research-split">
        <section className="card research-table">
          <DataTable rows={shown} columns={columns} sortable rowKey={r=>r.symbol} onRowClick={inspect}/>
          <p>Choose a symbol to inspect its indicators. Confidence measures agreement between indicators.</p>
        </section>
        {detail(active)}
      </div>}
  </main></AppShell>;
}
