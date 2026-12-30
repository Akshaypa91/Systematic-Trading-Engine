// Descriptive checks on a completed historical replay. Nothing here changes
// the selected trades, quantities or strategy parameters.
const round = (n) => Math.round(n * 100) / 100;
const sum = (rows, read) => round(rows.reduce((n, row) => n + read(row), 0));

export function replayReport(result) {
  const { log, months } = result;
  const excluded = log.filter((p) => p.status === 'Missing');
  const stale = log.filter((p) => p.stale);
  const included = log.length - excluded.length - stale.length;
  const closed = log.filter((p) => p.status === 'Closed');
  const realized = sum(closed, (p) => p.pnl);
  const unrealized = sum(
    log.filter((p) => p.status === 'Open'),
    (p) => p.pnl,
  );
  const bestWin = Math.max(0, ...closed.map((p) => p.pnl));
  const costs = round(result.fees + (result.slippage || 0));
  const gross = round(result.net + costs);
  const skips = new Map();
  for (const p of log) {
    if (p.status === 'Skipped') skips.set(p.reason, (skips.get(p.reason) || 0) + 1);
  }
  const issues = new Map();
  for (const p of [...excluded, ...stale]) {
    const reason = p.stale
      ? 'Gap during holding period'
      : p.reason.startsWith('Need')
        ? 'Too few prior sessions'
        : p.reason;
    issues.set(reason, (issues.get(reason) || 0) + 1);
  }
  const timeline = months.map((m) => {
    const signals = log.filter((p) => p.date.startsWith(m.month));
    const gaps = signals.filter((p) => p.status === 'Missing' || p.stale).length;
    return { ...m, count: signals.length, covered: signals.length - gaps };
  });
  const period = (rows) => ({
    from: rows[0].month,
    to: rows.at(-1).month,
    net: sum(rows, (m) => m.pnl),
    closes: sum(rows, (m) => m.wins + m.losses + m.flat),
    count: sum(rows, (m) => m.count),
    covered: sum(rows, (m) => m.covered),
  });
  // A fixed chronological split, never chosen by performance. Both periods
  // belong to the same replay, so this is not an independent validation.
  const split = Math.floor((months.length * 2) / 3);
  const periods = months.length >= 3 ? [period(timeline.slice(0, split)), period(timeline.slice(split))] : [];
  return {
    included,
    total: log.length,
    coverage: log.length ? (100 * included) / log.length : 0,
    issues: [...issues],
    skips: [...skips].sort((a, b) => b[1] - a[1]),
    closed: closed.length,
    realized,
    unrealized,
    netAfterExit: round(result.net - (result.openExitCost || 0)),
    bestWin: bestWin || null,
    withoutBestWin: bestWin ? round(result.net - bestWin) : null,
    timeline,
    periods,
    costs,
    gross,
    doubleCosts: round(gross - 2 * costs),
    reconciled: sum(log, (p) => p.pnl ?? 0) === result.net,
  };
}
