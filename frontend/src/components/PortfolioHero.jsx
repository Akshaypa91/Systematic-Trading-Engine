import { Wallet, TrendingUp, TrendingDown, Layers, Activity, Banknote, PieChart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Sparkline } from './ui';
import { inrCompact, inr, pct, colorOf, toneOf } from '../utils/format';

/**
 * PortfolioHero — the top-of-dashboard portfolio summary strip.
 * Reads the normalized portfolio object from WSContext / tradeAPI.getPortfolio.
 * All figures derive from real data; when uninitialized it shows a graceful
 * empty affordance instead of fake numbers.
 *
 * v4: adds Cash Available + Invested (cost basis of open positions) so the
 * strip covers equity, buying power and exposure at a glance.
 */
function Delta({ value, suffix = '%' }) {
  const tone = toneOf(value);
  const Icon = tone === 'neg' ? TrendingDown : TrendingUp;
  return (
    <span className={`hero-delta ${tone}`}>
      {tone !== 'flat' && <Icon size={13} aria-hidden="true" />}
      {suffix === '%' ? pct(value) : inr(value, { sign: true })}
    </span>
  );
}

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

function investedCost(openPositions) {
  if (!openPositions) return null;
  const entries = Array.isArray(openPositions)
    ? openPositions
    : Object.entries(openPositions).map(([symbol, v]) => ({ symbol, ...(v || {}) }));
  let sum = 0;
  let any = false;
  for (const p of entries) {
    const qty = n(p.qty ?? p.quantity ?? p.shares);
    const avg = n(p.avgPrice ?? p.avg_price ?? p.entryPrice ?? p.entry_price ?? p.entry);
    if (qty != null && avg != null) { sum += qty * avg; any = true; }
  }
  return any ? sum : 0;
}

export default function PortfolioHero({ portfolio, spark = [] }) {
  const p = portfolio || {};
  const equity = p.equity ?? p.capital ?? 0;
  const initial = p.initialCapital;
  const totalReturn = p.totalReturn ?? (initial ? (equity - initial) / initial * 100 : null);
  const todayPnl = p.openPnl;
  const overallPnl = p.totalPnl ?? (initial ? equity - initial : null);
  const positions = p.openPositionCount ?? (p.openPositions ? Object.keys(p.openPositions).length : 0);
  const invested = investedCost(p.openPositions);
  const cash = positions > 0 && p.capital != null ? p.capital : equity;

  const initialized = p.initialized !== false && (equity > 0 || positions > 0);
  if (!initialized) {
    return <div className="account-setup dash-section">
      <Wallet size={17}/>
      <span>{p.initialized === false ? 'Set your starting capital to track paper trades.' : 'Portfolio balances unavailable.'}</span>
      <Link to="/trade">{p.initialized === false ? 'Set up capital' : 'Open trade terminal'} →</Link>
    </div>;
  }

  return (
    <div className="hero-strip hero-strip-6 dash-section">
      <div className="hero-cell primary">
        <span className="hero-label"><Wallet size={12} /> Portfolio Equity</span>
        <span className="hero-value">{inr(equity)}</span>
        {initial && totalReturn != null ? (
          <div className="ui-hstack" style={{ gap: 8 }}>
            <Delta value={totalReturn} />
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              vs {inrCompact(initial)} initial
            </span>
          </div>
        ) : (
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>Account value</span>
        )}
        {spark.length > 1 && <div className="hero-spark"><Sparkline data={spark} width={96} height={30} /></div>}
      </div>

      <div className="hero-cell">
        <span className="hero-label"><Activity size={12} /> Open P&amp;L</span>
        <span className="hero-value md tnum" style={{ color: colorOf(todayPnl) }}>
          {todayPnl != null ? inr(todayPnl, { sign: true }) : '—'}
        </span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>Unrealized</span>
      </div>

      <div className="hero-cell">
        <span className="hero-label"><TrendingUp size={12} /> Overall P&amp;L</span>
        <span className="hero-value md tnum" style={{ color: colorOf(overallPnl) }}>
          {overallPnl != null ? inr(overallPnl, { sign: true }) : '—'}
        </span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>Since inception</span>
      </div>

      <div className="hero-cell">
        <span className="hero-label"><Banknote size={12} /> Cash Available</span>
        <span className="hero-value md tnum">{inrCompact(cash)}</span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>Buying power</span>
      </div>

      <div className="hero-cell">
        <span className="hero-label"><PieChart size={12} /> Invested</span>
        <span className="hero-value md tnum">{invested != null ? inrCompact(invested) : '—'}</span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>Cost basis · open</span>
      </div>

      <div className="hero-cell">
        <span className="hero-label"><Layers size={12} /> Open Positions</span>
        <span className="hero-value md tnum">{positions}</span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {p.source ? `${p.source} engine` : 'Live tracking'}
        </span>
      </div>
    </div>
  );
}
