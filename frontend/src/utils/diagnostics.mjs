export function feedSummary(diag) {
  const { websocket: ws = {}, restFeed: rest = {}, provider, brokerAuthenticated } = diag;
  const polling = provider === 'UPSTOX_REST' ||
    (provider !== 'UPSTOX_WS' && rest.running && !ws.connected);
  const feed = polling ? rest : ws;
  const symbols = polling ? rest.subscribed :
    (diag.feed?.watchedSymbols?.length ? diag.feed.watchedSymbols : ws.subscribedKeys);
  let title = 'No live feed';
  let detail = brokerAuthenticated === false
    ? 'Upstox is disconnected. Only stored closing prices are available.'
    : 'No recent market updates. Check the broker session and subscriptions.';
  if (provider === 'UPSTOX_WS') {
    title = 'Upstox streaming';
    detail = 'Receiving market updates over the provider WebSocket.';
  } else if (provider === 'UPSTOX_REST' || (polling && rest.marketOpen === false && brokerAuthenticated)) {
    title = rest.marketOpen === false ? 'Market closed' : 'Upstox polling';
    detail = rest.pollMs ? `Upstox REST checks for prices every ${rest.pollMs / 1000} seconds.` : 'Prices come from Upstox REST.';
  } else if (provider === 'UPSTOX/FALLBACK') {
    title = 'On-demand quotes';
    detail = 'Upstox is connected. Prices are available on request, with no recent feed ticks.';
  } else if (provider === 'SIM') {
    title = 'Simulated prices';
    detail = 'This session uses simulated market data.';
  }
  return { title, detail, feed, symbols: symbols ?? [], polling,
    missing: polling ? rest.missingSymbols ?? [] : [],
    active: ['UPSTOX_WS','UPSTOX_REST'].includes(provider) && feed.tickRate > 0 && !(polling && rest.marketOpen === false) };
}

export function timingSummary(latency) {
  const rows = [['feed_age','Feed age'], ['signal_calc','Signal calculation'], ['order_place','Order round trip']]
    .map(([key, label]) => {
      const stage = latency?.stages?.[key];
      return { label, median: stage?.p50 ?? latency?.reaction?.breakdown?.[key], p95: stage?.p95, samples: stage?.samples };
    });
  const measured = rows.filter(row => Number.isFinite(row.median));
  const total = measured.length === rows.length ? measured.reduce((sum, row) => sum + row.median, 0) : null;
  return { rows, total, count: measured.length };
}
