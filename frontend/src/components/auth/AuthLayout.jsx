import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Clock3, Moon, Sun, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { useThemeContext } from '../../context/ThemeContext';
import WorkspaceSwitch from '../WorkspaceSwitch';
import PortfolioPreview from './PortfolioPreview';
import BrandMark from '../BrandMark';
import CreatorLinks from '../CreatorLinks';
import Sparkline from '../ui/Sparkline';
import { MarketChart } from '../MarketChart';

// Fixed illustrative session, isolated from all authenticated quotes.
function session(price, delta, seed) {
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  let close = price - delta;
  const anchors = [
    [0,.18,.08,.36,.43,.21,.32,.68,.76,.58,.67,.55,.82,.96,.84,1],
    [0,-.2,.1,.01,.5,.65,.4,.6,.75,.95,.68,.7,.54,.64,.94,1],
    [0,-.22,.03,.32,.1,.25,.12,.52,.45,.83,.64,.53,.82,.69,1.07,1],
    [0,.36,.51,.21,.62,.77,.69,.95,.55,.44,.6,.72,.66,.9,1.15,1],
  ][seed];
  seed = 39 + seed * 123;
  return Array.from({length:75},(_,i)=>{
    const j = Math.floor(i/5);
    const phase = (i%5+1)/5;
    const trend = anchors[j]*(1-phase)+anchors[j+1]*phase;
    const o = close;
    const scale = Math.abs(delta);
    close = i===74 ? price : price-delta+delta*trend+scale*(random()-.5)*.16;
    const m = 555+i*5;
    const t = String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
    return {o,c:close,h:Math.max(o,close)+random()*scale*.064,l:Math.min(o,close)-random()*scale*.063,
      v:Math.round((.25+random()**3+Math.abs(close-o)/scale*4)*130000),t,label:t};
  });
}

const indices = [
  ['NIFTY 50','NSE',24857.30,186.45],
  ['SENSEX','BSE',81455.40,391.26],
  ['BANK NIFTY','NSE',51295.95,-167.80],
  ['INDIA VIX','NSE',13.62,-.38],
].map(([name,exchange,price,delta],i)=>({name,exchange,price,delta,bars:session(price,delta,i)}));

function aggregate(bars, minutes) {
  const size = minutes/5;
  const result = [];
  for(let i=0;i<bars.length;i+=size){
    const group=bars.slice(i,i+size);
    result.push({...group[0],c:group.at(-1).c,h:Math.max(...group.map(b=>b.h)),
      l:Math.min(...group.map(b=>b.l)),v:group.reduce((sum,b)=>sum+b.v,0)});
  }
  return result;
}

function Clock() {
  const [now,setNow] = useState(()=>new Date());
  useEffect(()=>{
    const id=setInterval(()=>setNow(new Date()),1000);
    return ()=>clearInterval(id);
  },[]);
  return <time><Clock3 size={15}/>{now.toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'})} IST</time>;
}

export default function AuthLayout({children,footer}) {
  const {pathname}=useLocation();
  const {isDark,toggleTheme}=useThemeContext();
  const [selected,select]=useState(indices[0]);
  const [investor,setInvestor]=useState(false);
  const [minutes,setMinutes]=useState(5);
  return <div className="terminal">
    <header><div className="desk-width">
      <BrandMark size={38}/><b>SYSTRA</b><span>Systematic Trading Engine</span>
      <Clock/>
      <button onClick={toggleTheme} aria-label={isDark?'Switch to light theme':'Switch to dark theme'}>
        {isDark?<Sun size={18}/>:<Moon size={18}/>}
      </button>
      {pathname==='/login' && <a className="desk-jump" href="#account">Sign in</a>}
    </div></header>
    <main className="desk-width">
      <div className="desk-heading"><h1>{investor?'Portfolio overview':'Market overview'}</h1><span>Simulated data</span>
        <WorkspaceSwitch investor={investor} onChange={setInvestor}/></div>
      <div className="quote-grid">
        {indices.map(index=>{
          const {name,price,delta,bars}=index;
          const Arrow=delta>0?ArrowUpRight:ArrowDownRight;
          return <button key={name} aria-pressed={!investor && selected===index} onClick={()=>{select(index);setInvestor(false)}}>
            <span>{name}</span>
            <strong>{price.toLocaleString('en-IN',{minimumFractionDigits:2})}</strong>
            <small style={{color:delta>0?'var(--green)':'var(--red)'}}><Arrow size={15}/>{delta>0?'+':''}{delta.toFixed(2)} ({(100*delta/(price-delta)).toFixed(2)}%)</small>
            <Sparkline data={bars.map(b=>b.c)} width={116} height={45}/>
          </button>;
        })}
      </div>
      <div className="desk-grid">
        {investor ? <PortfolioPreview/> : <MarketChart name={selected.name} exchange={selected.exchange} bars={aggregate(selected.bars,minutes)} status="Simulated session · 09:15 – 15:30 IST">
          {[5,15,30,60].map(n=><button key={n} aria-pressed={minutes===n} onClick={()=>setMinutes(n)}>{n===60?'1h':n+'m'}</button>)}
        </MarketChart>}
        {children}
      </div>
    </main>
    <footer className="desk-width"><span>{footer || '© '+new Date().getFullYear()+' SYSTRA'}</span><CreatorLinks/></footer>
  </div>;
}
