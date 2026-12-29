import { useEffect, useState } from 'react';
import { marketAPI } from '../services/api';
import { MarketChart } from './MarketChart';

export default function HistoryPreview({symbol,startDate,endDate}) {
  const [prices,setPrices]=useState(null);
  useEffect(()=>{
    if(!/^[A-Z0-9&.-]{1,30}$/.test(symbol)) return;
    let active=true;
    const timer=setTimeout(()=>{
      marketAPI.getStoredPrices(symbol,2000)
        .then(({data})=>{if(active)setPrices(data.data||[])})
        .catch(()=>{if(active)setPrices([])});
    },350);
    return ()=>{active=false;clearTimeout(timer)};
  },[symbol]);
  const bars=(prices||[]).filter(r=>r.date>=startDate && r.date<=endDate && [r.open,r.close,r.high,r.low].every(n=>n>0))
    .map(r=>({t:r.date,label:r.date.slice(0,7),o:+r.open,c:+r.close,h:+r.high,l:+r.low,v:+r.volume||0}));
  const message=!symbol?'Choose a stock':!prices?'Loading daily prices…':!bars.length?'No stored candles in this range. Try a different period.':
    bars.length+' stored daily bars · '+bars[0].t+' to '+bars.at(-1).t;
  return <div>
    <MarketChart name={symbol||'Price history'} exchange="Daily preview" bars={bars} status={message}/>
    <p className="research-hint">This preview shows historical prices. The backtest uses the first 200 daily bars to initialize indicators and needs at least 201 bars.</p>
  </div>;
}
