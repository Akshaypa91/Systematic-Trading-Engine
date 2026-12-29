import { Link } from 'react-router-dom';
import { ArrowUpRight, History } from 'lucide-react';
import { price } from '../utils/format';

export default function AccountActivity({portfolio}) {
  const fills = [...(portfolio?.trades || [])]
    .sort((a,b)=>Date.parse(b.executedAt)-Date.parse(a.executedAt)).slice(0,5);
  return <section className="card desk-activity">
    <header>
      <h2><History size={17}/>Recent fills</h2>
      <Link to="/live">Paper engine <ArrowUpRight size={14}/></Link>
    </header>
    {portfolio?.historyAvailable === false ? <p>Fill history unavailable</p> :
      !fills.length ? <p>No recorded paper fills</p> :
      <ul>{fills.map(fill=><li key={fill.id}>
        <div><strong>{fill.symbol}</strong><small>{fill.executedAt && new Date(fill.executedAt).toLocaleString('en-GB',{
          timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'
        })} IST</small></div>
        <span className="direction" data-side={fill.action}>{fill.action}</span>
        <div>{price(fill.price)}<small>Qty {fill.qty}</small></div>
      </li>)}</ul>}
  </section>;
}
