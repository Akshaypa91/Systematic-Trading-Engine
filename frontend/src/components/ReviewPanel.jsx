import { Loader2 } from 'lucide-react';

export function ReviewState({ icon, title, children, loading = false }) {
  const Icon = loading ? Loader2 : icon;
  return (
    <div className="card review-state" role="status">
      <span><Icon size={23} className={loading ? 'animate-spin' : ''} aria-hidden="true" /></span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Metric({ label, value, color, hint }) {
  return (
    <div className="review-metric">
      <dt>{label}</dt>
      <dd style={{ color }}>{value}{hint && <small>{hint}</small>}</dd>
    </div>
  );
}
