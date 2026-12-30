import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Save, Trash2, PenLine, X, Search, Plus, Link2 } from 'lucide-react';
import DeskHeader from '../components/DeskHeader';
import { ReviewState } from '../components/ReviewPanel';
import AppShell from '../components/AppShell';
import { tradeJournalAPI, simAPI } from '../services/api';
import { blank, fromEntry, matches, pendingTrades, sideOf } from '../utils/journal.mjs';
import './TradeJournal.css';

const date = value => value ? new Date(value).toLocaleString('en-IN', {
  timeZone:'Asia/Kolkata', day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:false,
}) : '—';
const money = (value, signed = false) => value == null ? '—' : Number(value).toLocaleString('en-IN', {
  style:'currency', currency:'INR', signDisplay:signed ? 'exceptZero' : 'auto',
});
const writing = [
  ['entryReason','Entry reason','What prompted the trade?'],
  ['exitReason','Exit reason','What changed?'],
  ['notes','Notes','Add context or observations'],
  ['lessonsLearned','Lessons learned','What would you repeat or change?'],
];

function Identity({ item }) {
  const side = sideOf(item);
  return <span className="jt-top"><strong>{item.symbol}</strong>
    {side && <span className={'badge badge-' + side.toLowerCase()}>{side}</span>}
  </span>;
}

export default function TradeJournal() {
  const [entries, setEntries] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [trades, setTrades] = useState(null);
  const [form, setForm] = useState(blank);
  const [baseline, setBaseline] = useState(blank);
  const [original, setOriginal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState(null);
  const [query, setQuery] = useState('');
  const [side, setSide] = useState('');
  const [more, setMore] = useState(false);
  const [limit, setLimit] = useState(8);
  const request = useRef(false);
  const editor = useRef(null);
  const history = useRef(null);

  const load = useCallback(async (before = null) => {
    if (request.current) return;
    request.current = true;
    setLoading(true);
    setError('');
    try {
      const [list, stats, portfolio] = await Promise.all([
        tradeJournalAPI.list({ limit:100, before:before ?? undefined }),
        before ? null : tradeJournalAPI.analytics().catch(() => null),
        before ? null : simAPI.getPortfolio().catch(() => null),
      ]);
      const rows = list.data.data;
      setEntries(prev => before ? [...prev, ...rows] : rows);
      setMore(!!list.data.hasMore);
      if (!before) {
        setAnalytics(stats?.data?.data ?? null);
        setTrades(portfolio?.data?.data?.trades ?? null);
      }
    } catch {
      setError('Could not refresh the journal. Try again.');
    } finally {
      request.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const pending = pendingTrades(trades || [], entries, analytics?.linkedTradeIds);
  const available = trades != null && (!more || analytics?.linkedTradeIds != null);
  const saved = tab === 'saved' || (!tab && (!available || !pending.length));
  const results = (saved ? entries : pending).filter(item => matches(item, query, side));
  const dirty = Object.keys(blank).some(key => String(form[key]) !== String(baseline[key]));
  const busy = loading || saving;
  const linked = form.tradeId != null;

  function update(field, value) {
    setMessage('');
    setForm(prev => ({...prev, [field]:value}));
  }
  function openEditor(next, entry = null) {
    if (dirty && !window.confirm('Discard unsaved changes and switch entries?')) return;
    setOriginal(entry);
    setBaseline(next);
    setForm(next);
    setMessage('');
    editor.current.scrollIntoView({block:'nearest'});
    editor.current.querySelector(next.tradeId != null || entry ? 'textarea' : 'input').focus({preventScroll:true});
  }
  function switchTab(next) {
    setTab(next);
    setQuery('');
    setSide('');
    setLimit(8);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setSaving(true);
    setMessage('');
    try {
      const payload = {
        ...form, symbol:form.symbol.trim().toUpperCase(), side:form.side || null,
        confidenceScore:form.confidenceScore === '' ? null : Number(form.confidenceScore),
      };
      const res = original ? await tradeJournalAPI.update(original.id, payload) : await tradeJournalAPI.create(payload);
      const entry = res.data.data;
      setEntries(prev => [entry, ...prev.filter(row => row.id !== entry.id)]);
      setOriginal(null);
      setBaseline(blank);
      setForm(blank);
      setMessage(entry.symbol + (original ? ' entry updated.' : ' entry saved.'));
      switchTab('saved');
      if (!original) await load();
      else {
        const stats = await tradeJournalAPI.analytics().catch(() => null);
        setAnalytics(stats?.data?.data ?? null);
      }
    } catch (err) {
      setMessage(err.response?.data?.error || 'Unable to save. Your draft is still here.');
    } finally { setSaving(false); }
  }

  async function remove(entry) {
    if (!window.confirm('Permanently delete this ' + entry.symbol + ' entry?')) return;
    setSaving(true);
    try {
      await tradeJournalAPI.remove(entry.id);
      setEntries(prev => prev.filter(row => row.id !== entry.id));
      await load();
    } catch { setError('Could not delete this entry.'); }
    finally { setSaving(false); }
  }

  return <AppShell>
    <main className="page-content journal-page">
      <DeskHeader icon={BookOpen} title="Trade Journal" subtitle="Review paper trades and keep personal notes" refresh={() => load()} busy={busy}>
        <button className="btn btn-ghost jump-editor" disabled={saving} onClick={() => {
          editor.current.scrollIntoView({block:'start'});
        }}><Plus size={15}/>{dirty || linked || original ? 'Resume entry' : 'New entry'}</button>
      </DeskHeader>
      {error && <div className="journal-error" role="alert">{error}</div>}
      {analytics?.totalEntries > 0 && <div className="journal-summary">
        <span><b>{analytics.totalEntries}</b> entries</span>
        <span><b>{analytics.buyNotes}</b> buy · <b>{analytics.sellNotes}</b> sell</span>
        {analytics.avgConfidence != null && <span><b>{analytics.avgConfidence}%</b> avg. confidence</span>}
        {available && <span><b>{trades.length - pending.length} / {trades.length}</b> recent trades reviewed</span>}
      </div>}
      <div className="journal-layout">
        <form ref={editor} id="journal-form" className="card journal-form" onSubmit={submit}>
          <h2><PenLine size={17}/>{original ? 'Edit entry' : 'New entry'}
            {(dirty || linked || original) && <button type="button" disabled={saving} onClick={() => openEditor(blank)}><X size={14}/>{original ? 'Cancel' : 'Clear'}</button>}
          </h2>
          {linked && <div className="journal-linked"><Link2 size={15}/>Paper trade #{form.tradeId}
            {!original && <button type="button" disabled={saving} onClick={() => update('tradeId',null)}>Unlink</button>}
          </div>}
          <fieldset disabled={saving}>
            <div className="journal-form-grid">
              <label>Symbol
                <input required maxLength={20} readOnly={linked} value={form.symbol} placeholder="e.g. TCS" onChange={e => update('symbol',e.target.value.toUpperCase())}/>
              </label>
              <div className="journal-direction">Side
                <div role="group" aria-label="Trade side">{['BUY','SELL'].map(value =>
                  <button key={value} type="button" disabled={linked} aria-pressed={form.side === value}
                    onClick={() => update('side',value)}>{value}</button>)}</div>
              </div>
              <label>Confidence (%)
                <input type="number" min="0" max="100" step="0.01" value={form.confidenceScore} onChange={e => update('confidenceScore',e.target.value)} placeholder="0–100"/>
              </label>
              <label>Tags
                <input value={form.tags} onChange={e => update('tags',e.target.value)} placeholder="Comma-separated"/>
              </label>
            </div>
            <div className="journal-writing">{writing.map(([key,label,placeholder]) =>
              <label key={key}>{label}<textarea rows={2} value={form[key]} placeholder={placeholder} onChange={e => update(key,e.target.value)}/></label>)}
            </div>
            <label>Screenshot URL
              <input type="url" value={form.screenshotUrl} onChange={e => update('screenshotUrl',e.target.value)} placeholder="https://…"/>
            </label>
          </fieldset>
          <button className="btn btn-solid" type="submit" disabled={busy || !form.symbol.trim() || (original && !dirty)}>
            <Save size={15}/>{saving ? 'Saving…' : original ? 'Save changes' : 'Save entry'}
          </button>
          {message && <p role="status">{message}</p>}
          <button type="button" className="jump-editor" onClick={() => history.current.scrollIntoView({block:'start'})}>Back to journal history</button>
        </form>

        <section ref={history} className="card journal-list" aria-label="Journal history">
          <div className="journal-switch" role="group" aria-label="Journal view">
            <button aria-pressed={!saved} onClick={() => switchTab('pending')}>Needs a note <b>{available ? pending.length : '—'}</b></button>
            <button aria-pressed={saved} onClick={() => switchTab('saved')}>Saved <b>{analytics?.totalEntries ?? entries.length}</b></button>
          </div>
          <div className="journal-filter">
            <label><Search size={15}/><input type="search" aria-label="Search journal" placeholder={saved ? 'Symbol, tag or text' : 'Find a symbol'} value={query} onChange={e => { setQuery(e.target.value); setLimit(8); }}/></label>
            <select aria-label="Filter by side" value={side} onChange={e => { setSide(e.target.value); setLimit(8); }}>
              <option value="">All sides</option><option value="BUY">Buy</option><option value="SELL">Sell</option>
            </select>
          </div>
          {saved && analytics?.topTags?.length > 0 && <div className="journal-chips">{analytics.topTags.map(t =>
            <button key={t.tag} aria-pressed={query === t.tag} onClick={() => setQuery(query === t.tag ? '' : t.tag)}>{t.tag} · {t.count}</button>)}</div>}
          {loading && !entries.length ? <ReviewState loading title="Loading journal…"/> :
            !saved && !available ? <p role="status">Trade links unavailable. Refresh to try again.</p> :
            !results.length ? <div className="journal-zero">
              {query || side ? <>No matches in loaded records. <button onClick={() => switchTab(saved ? 'saved' : 'pending')}>Clear filters</button></> :
                saved ? 'Saved notes will appear here.' : 'No recent paper trades need a note.'}
            </div> : saved ? results.slice(0,limit).map(entry =>
              <article key={entry.id} className="journal-entry">
                <div className="journal-entry-head">
                  <Identity item={entry}/>
                  <div>
                    <button disabled={saving} aria-label={'Edit '+entry.symbol} onClick={() => openEditor(fromEntry(entry),entry)}><PenLine size={16}/></button>
                    <button disabled={busy || original?.id === entry.id} aria-label={'Delete '+entry.symbol} onClick={() => remove(entry)}><Trash2 size={16}/></button>
                  </div>
                </div>
                <div className="journal-entry-meta">{date(entry.createdAt)} IST
                  {entry.confidenceScore != null && ' · '+entry.confidenceScore+'% confidence'}
                  {entry.tradeId != null && ' · #'+entry.tradeId}
                </div>
                {writing.map(([key,label]) => entry[key] && <p key={key}><b>{label}</b> {entry[key]}</p>)}
                {entry.screenshotUrl && <a href={entry.screenshotUrl} target="_blank" rel="noreferrer">Open screenshot</a>}
                <div className="journal-entry-tags">{entry.tags?.map((tag,i) => <span key={i}>{tag}</span>)}</div>
              </article>) :
              <div className="journal-todo-list">
                {results.slice(0,limit).map(t =>
                  <button key={t.id} disabled={saving} className="journal-todo-row" aria-pressed={String(form.tradeId) === String(t.id)}
                    onClick={() => openEditor({...blank,symbol:t.symbol,side:sideOf(t),tradeId:t.id})}>
                    <span className="jt-main"><Identity item={t}/><span className="jt-when">{date(t.executedAt)} · #{t.id}</span></span>
                    <span className="jt-nums"><span className="jt-price">{t.qty} × {money(t.price)}</span>
                      {t.pnl != null && <span className="jt-pnl" style={{color:t.pnl > 0 ? 'var(--green)' : t.pnl < 0 ? 'var(--red)' : 'var(--text-muted)'}}>{money(t.pnl,true)}</span>}
                    </span><PenLine size={14} className="jt-icon"/>
                  </button>)}
              </div>}
          {results.length > limit && <button className="btn btn-ghost" onClick={() => setLimit(limit+8)}>Show more ({results.length-limit})</button>}
          {saved && more && results.length <= limit && <button className="btn btn-ghost" disabled={busy} onClick={() => load(entries.at(-1).id)}>Load older entries</button>}
          <small>{saved ? 'Saved entries' : 'Recent paper trades'} · Times in IST</small>
        </section>
      </div>
    </main>
  </AppShell>;
}
