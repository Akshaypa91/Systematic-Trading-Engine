// Same thresholds as the screener's BUY_CANDIDATES / SELL_CANDIDATES filters.
export function candidate({rsi,zScore}) {
  if (rsi==null && zScore==null) return null;
  const buy = zScore < -1.5 || (rsi!=null && rsi<35);
  const sell = zScore > 1.5 || rsi>65;
  return buy && sell ? 'MIXED' : buy ? 'BUY' : sell ? 'SELL' : 'HOLD';
}

const day = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
export function performance(samples) {
  const closes = new Map();
  let peak = 0, drawdown = 0;
  const curve = samples.filter(p=>p.equity!=null && Number.isFinite(+p.equity) && Number.isFinite(+new Date(p.t)))
    .map(p=>({t:+new Date(p.t),equity:+p.equity})).sort((a,b)=>a.t-b.t);
  for(const point of curve) {
    peak = Math.max(peak,point.equity);
    point.drawdown = peak ? (point.equity/peak-1)*100 : 0;
    drawdown = Math.min(drawdown,point.drawdown);
    closes.set(day.format(point.t),point);
  }
  const days = [...closes.values()];
  const returns = days.flatMap((p,i)=>i && days[i-1].equity>0 ?
    [{t:p.t,change:(p.equity/days[i-1].equity-1)*100}] : []).slice(-30);
  return {curve,returns,drawdown:curve.length>1?drawdown:null};
}

export function runParameters(form) {
  return {...form, symbol:form.symbol.trim().toUpperCase(), initialCapital:Number(form.initialCapital),
    stopLossPct:form.stopLossPct/100, takeProfitPct:form.takeProfitPct/100, riskPerTrade:form.riskPerTrade/100};
}

export const money = v => v == null ? '—' : '₹' + Number(v).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
export const percent = v => v == null ? '—' : (v*100).toFixed(1)+'%';

export function signalSource(signal, now=Date.now()) {
  if(signal.source!=='LIVE') return signal.source;
  const ist=new Date(now+330*60000);
  const minute=ist.getUTCHours()*60+ist.getUTCMinutes();
  if(ist.getUTCDay()%6===0 || minute<555 || minute>=930) return 'SESSION_CLOSED';
  return now-Date.parse(signal.timestamp)>60000 ? 'STALE' : 'LIVE';
}
