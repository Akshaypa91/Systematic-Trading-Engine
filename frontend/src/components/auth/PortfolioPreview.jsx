import Holdings from '../Holdings';
import { inr, colorOf } from '../../utils/format';

// Read-only positions for the public demo. No broker or session data enters this view.
const rows = [
  ['HDFCBANK','Banking',130,1572,1695.55,1681],
  ['RELIANCE','Energy',120,1281,1374.65,1383.20],
  ['INFY','Technology',86,1628,1576.85,1562],
  ['TCS','Technology',30,3150,3412.30,3394],
  ['SBIN','Banking',84,754,801.20,812],
].map(([symbol,sector,qty,avgPrice,ltp,previous])=>({
  symbol,sector,qty,avgPrice,ltp, invested:qty*avgPrice, currentValue:qty*ltp,
  totalGain:qty*(ltp-avgPrice), todayGain:qty*(ltp-previous),
}));
const stats = [['Current value','currentValue'],['Invested','invested'],['Today’s P&L','todayGain'],['Total P&L','totalGain']];

export default function PortfolioPreview() {
  return <section className="portfolio-preview">
    <div className="preview-stats">{stats.map(([name,key],i)=>{
      const value = rows.reduce((sum,row)=>sum+row[key],0);
      return <div key={key}>{name}<strong style={{color:i>=2?colorOf(value):'var(--text-primary)'}}>{inr(value,{sign:i>=2})}</strong></div>;
    })}</div>
    <Holdings rows={rows}/>
  </section>;
}
