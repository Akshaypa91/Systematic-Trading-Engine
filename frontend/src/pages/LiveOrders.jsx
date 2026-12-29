// src/pages/LiveOrders.jsx — Phase 2 Live Order Book
// ─────────────────────────────────────────────────────────────────────────────
// Real broker order book: pending / completed / cancelled / rejected / partial,
// with average price, filled qty, broker order id, and a cancel action for
// open orders. Read-only sync from /api/live/orders (DB audit merged with the
// live Upstox order book).
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback, useRef } from 'react';
import DeskHeader from '../components/DeskHeader';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Toast from '../components/Toast';
import { liveAPI } from '../services/api';
import { useTradingMode } from '../context/TradingModeContext';
import { ScrollText, Search, X } from 'lucide-react';

const FILTERS = ['ALL', 'PENDING', 'COMPLETED', 'PARTIAL', 'CANCELLED', 'REJECTED'];

const STATUS_COLOR = {
  PENDING:   'var(--amber)',
  COMPLETED: 'var(--green)',
  PARTIAL:   'var(--cyan)',
  CANCELLED: 'var(--text-muted)',
  REJECTED:  'var(--red)',
};

const money = (v) => v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function LiveOrders() {
  const { brokerLinked } = useTradingMode();
  const [query, setQuery] = useState('');
  const [book, setBook] = useState(null);
  const [error, setError] = useState('');
  const [orders,  setOrders]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter,  setFilter]  = useState('ALL');
  const [toast,   setToast]   = useState(null);
  const [cancelling, setCancelling] = useState(null);

  const generation = useRef(0);
  const load = useCallback(async () => {
    const id = ++generation.current;
    if (!brokerLinked) {
      setOrders([]); setBook(null); setLoading(false); setError('');
      return;
    }
    try {
      const { data } = await liveAPI.orders();
      if (id !== generation.current) return;
      if (!Array.isArray(data.data)) throw new Error('Invalid order book');
      setOrders(data.data);
      setBook({ synced: data.synced, sandbox: data.sandbox });
      setError('');
    } catch (err) {
      if (id !== generation.current) return;
      setError(err.response?.data?.message || 'Unable to refresh orders. Previous results may be stale.');
    } finally { if (id === generation.current) setLoading(false); }
  }, [brokerLinked]);

  useEffect(() => {
    let active = true, timer;
    async function poll() {
      await load();
      if (active && brokerLinked) timer = setTimeout(poll, 5000);
    }
    poll();
    return () => { active = false; clearTimeout(timer); };
  }, [load, brokerLinked]);

  async function cancel(o) {
    if (!o.brokerOrderId) return;
    setCancelling(o.brokerOrderId);
    try {
      await liveAPI.cancelOrder(o.brokerOrderId);
      setToast({ msg: `Cancel requested for ${o.symbol}`, type: 'success' });
      load();
    } catch (err) {
      setToast({ msg: err.response?.data?.error || 'Cancel failed', type: 'error' });
    } finally {
      setCancelling(null);
    }
  }

  const filtered = orders.filter(o => (filter === 'ALL' || o.status === filter) &&
    [o.symbol,o.brokerOrderId].some(field => String(field ?? '').toLowerCase().includes(query.trim().toLowerCase())));
  const counts = FILTERS.reduce((a, f) => {
    a[f] = f === 'ALL' ? orders.length : orders.filter(o => o.status === f).length;
    return a;
  }, {});

  return (
    <AppShell>
      <main className="page-content">
        <DeskHeader icon={ScrollText} title="Orders" subtitle="Upstox order book and saved history" refresh={load} busy={loading}>
          {book?.sandbox && <span className="book-tag">Sandbox routing · account read-only</span>}
        </DeskHeader>
        {error && <div className="book-warning" role="alert">{error}</div>}
        {brokerLinked && book && !book.synced && <div className="book-warning">Broker sync unavailable. Showing saved orders only.</div>}
        <div className="card order-book">
          <div className="order-controls">
            <div className="order-tabs">
              {FILTERS.map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>
                {f.toLowerCase()} <span>{book ? counts[f] : '–'}</span>
              </button>)}
            </div>
            <label className="order-search"><Search size={15}/><input type="search" value={query}
              onChange={e=>setQuery(e.target.value)} aria-label="Search orders" placeholder="Symbol or order ID"/></label>
          </div>
          {/* Table */}
          {filtered.length === 0 ? (
            <div className="book-empty">
              <ScrollText size={26}/>
              <h2>{loading ? 'Loading orders…' : !brokerLinked ? 'Broker offline' : error || !book?.synced ? 'Order book unavailable' : orders.length ? 'No matching orders' : 'No broker orders yet'}</h2>
              {orders.length > 0 ? <button className="btn btn-ghost" onClick={()=>{setFilter('ALL');setQuery('')}}>Clear filters</button>
                : !loading && <><p>Paper trades are recorded separately in the paper engine.</p>
                <Link to="/live">View paper trades →</Link></>}
            </div>
          ) : (
            <div style={{ padding: 0, overflow: 'auto' }}>
              <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: 'var(--bg-elevated)', textAlign: 'left' }}>
                    {['Symbol', 'Side', 'Type', 'Product', 'Qty', 'Filled', 'Price', 'Avg', 'Status', 'Broker ID', ''].map(h => (
                      <th key={h} style={{ padding: '10px 12px', fontSize: 9.5, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(o => (
                    <tr key={o.id} style={{ borderTop: '1px solid var(--border)' }}>
                      <td style={{ padding: '10px 12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {o.symbol}{o.sandbox && <span style={{ marginLeft: 6, fontSize: 8, color: 'var(--amber)' }}>SBX</span>}
                      </td>
                      <td style={{ padding: '10px 12px', color: o.side === 'BUY' ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>{o.side}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>{o.orderType}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>{o.product || '—'}</td>
                      <td style={{ padding: '10px 12px' }}>{o.qty}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>{o.filledQty ?? '—'}</td>
                      <td style={{ padding: '10px 12px' }}>{money(o.price)}</td>
                      <td style={{ padding: '10px 12px' }}>{money(o.avgPrice)}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ color: STATUS_COLOR[o.status] || 'var(--text-secondary)', fontWeight: 700 }}>● {o.status}</span>
                      </td>
                      <td style={{ padding: '10px 12px', color: 'var(--text-muted)', fontSize: 10.5 }}>{o.brokerOrderId || '—'}</td>
                      <td style={{ padding: '10px 12px' }}>
                        {brokerLinked && !error && o.cancellable && o.status === 'PENDING' && o.brokerOrderId && (
                          <button onClick={() => cancel(o)} disabled={cancelling === o.brokerOrderId}
                            title="Cancel order"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 10.5, fontWeight: 700, background: 'color-mix(in srgb, var(--red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--red) 30%, transparent)', color: 'var(--red)' }}>
                            <X size={11} /> {cancelling === o.brokerOrderId ? '…' : 'Cancel'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
      {toast && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 50 }}>
          <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />
        </div>
      )}
    </AppShell>
  );
}
