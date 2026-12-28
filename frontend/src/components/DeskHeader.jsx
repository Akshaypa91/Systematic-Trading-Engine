import { RefreshCw } from 'lucide-react';

export default function DeskHeader({ title, subtitle, icon, refresh, busy, children }) {
  const Icon = icon;
  return <div className="book-heading">
    <div className="book-icon"><Icon size={20}/></div>
    <div><h1>{title}</h1><p>{subtitle}</p></div>
    <div className="book-actions">
      {children}
      {refresh && <button className="btn btn-ghost" onClick={refresh} disabled={busy}>
        <RefreshCw size={14} className={busy ? 'animate-spin' : ''}/>Refresh
      </button>}
    </div>
  </div>;
}
