export const blank = {
  symbol: '', side: 'BUY', tradeId: null, entryReason: '', exitReason: '',
  notes: '', confidenceScore: '', screenshotUrl: '', tags: '', lessonsLearned: '',
};

export function fromEntry(entry) {
  const fields = Object.keys(blank).map(key => [key, entry[key] ?? blank[key]]);
  return { ...Object.fromEntries(fields), tags: (entry.tags || []).join(', '), side: entry.side ?? '' };
}

export const sideOf = trade => String(trade.action ?? trade.side ?? '').toUpperCase();

export function pendingTrades(trades, entries, linked = []) {
  const done = new Set([...linked, ...entries.map(e => e.tradeId)].map(String));
  return trades.filter(t => t.id != null && !done.has(String(t.id)));
}

export function matches(item, query, side) {
  if (side && sideOf(item) !== side) return false;
  return [item.symbol, item.entryReason, item.exitReason, item.notes, item.lessonsLearned, ...(item.tags || [])]
    .some(value => String(value ?? '').toLowerCase().includes(query.trim().toLowerCase()));
}
