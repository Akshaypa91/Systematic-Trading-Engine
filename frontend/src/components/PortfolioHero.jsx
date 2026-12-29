import { Wallet, TrendingUp, Layers, Banknote } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Sparkline } from './ui';
import { inr, pct, colorOf } from '../utils/format';

function Balance({ icon, label, value, color, children, spark }) {
  const Icon = icon;
  return <div className="card desk-balance">
    <dt><Icon size={16} aria-hidden="true"/>{label}</dt>
    <dd>
      <strong style={{color}}>{value}</strong>
      <div>{children}</div>
      {spark?.length > 1 && <Sparkline data={spark} color="var(--cyan)" width={82} height={32}/>}
    </dd>
  </div>;
}

export default function PortfolioHero({ portfolio:p, spark, busy, error }) {
  if (!p?.initialized) {
    return <div className="account-setup dash-section" role="status">
      <Wallet size={17}/>
      {busy ? 'Loading paper account…' : error ? 'Paper balances unavailable' :
        <Link to="/trade">Set starting capital for your paper account →</Link>}
    </div>;
  }
  const count = Object.keys(p.positions || {}).length;
  const share = p.totalValue > 0 ? 100 * p.positionsValue / p.totalValue : null;
  return <dl className="desk-balances dash-section" aria-label="Paper account">
    <Balance icon={Wallet} label="Paper equity" value={inr(p.totalValue)} spark={spark}>
      <span style={{color:colorOf(p.totalPnLPct)}}>{pct(p.totalPnLPct)}</span> since start
    </Balance>
    <Balance icon={TrendingUp} label="Total P&L" value={inr(p.totalPnL,{sign:true})} color={colorOf(p.totalPnL)}>
      {inr(p.realizedPnL,{sign:true})} realized
    </Balance>
    <Balance icon={Layers} label="Open P&L" value={inr(p.unrealizedPnL,{sign:true})} color={colorOf(p.unrealizedPnL)}>
      {count} open position{count===1?'':'s'}
    </Balance>
    <Balance icon={Banknote} label="Available cash" value={inr(p.capital)}>
      {share != null && <><meter min="0" max="100" value={share} aria-label="Invested percentage"/> {share.toFixed(1)}% invested</>}
    </Balance>
  </dl>;
}
