// src/components/IndicesStrip.jsx
// NIFTY 50 · SENSEX · BANK NIFTY ticker — the first thing every broker app
// shows, because a trading screen without market context feels like a form.
// Renders nothing when the backend has no real index quotes (no broker
// session): an absent strip is honest, a frozen or invented one is not.
import { useEffect, useRef, useState } from 'react';
import { marketAPI } from '../services/api';
import { TrendingUp, TrendingDown } from 'lucide-react';

const REFRESH_MS = 20000;

function fmtIdx(v) {
  return Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function IndicesStrip() {
  const [indices, setIndices] = useState([]);
  const timer = useRef();

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await marketAPI.getIndices();
        if (alive && Array.isArray(r.data?.data)) setIndices(r.data.data);
      } catch { /* keep last snapshot */ }
    };
    load();
    timer.current = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(timer.current); };
  }, []);

  if (!indices.length) return null;

  return (
    <div className="index-tape" role="group" aria-label="Market indices">
      {indices.map(ix => {
        const up = ix.change > 0;
        const Arrow = up ? TrendingUp : TrendingDown;
        const color = ix.change == null || ix.change === 0 ? 'var(--text-muted)' : up ? 'var(--green)' : 'var(--red)';
        return (
          <div key={ix.name}>
            <span>{ix.name}</span>
            <strong>{ix.ltp == null ? '—' : fmtIdx(ix.ltp)}</strong>
            <small style={{color}}>
              {!!ix.change && <Arrow size={14} aria-hidden="true"/>}
              {ix.change == null ? '—' : (up ? '+' : '') + fmtIdx(ix.change)}
              {ix.changePct != null && ' (' + fmtIdx(ix.changePct) + '%)'}
            </small>
          </div>
        );
      })}
    </div>
  );
}
