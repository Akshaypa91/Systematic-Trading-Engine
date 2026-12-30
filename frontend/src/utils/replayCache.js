// Public historical candles only. Never persist the user's signals, portfolio,
// credentials or account details in this cache.
let connection;
const memory = new Map();
const inflight = new Map();
const day = 86400000;
function database() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  connection ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('systra-swing-history', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('history');
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(req.error);
  }).catch(() => null);
  return connection;
}

async function read(keys) {
  const missing = keys.filter((k) => !memory.has(k));
  if (!missing.length) return;
  const db = await database();
  if (!db) return;
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('history');
      const store = tx.objectStore('history');
      tx.oncomplete = resolve;
      tx.onabort = reject;
      for (const key of missing) {
        const req = store.get(key);
        req.onsuccess = () => {
          if (req.result && !memory.has(key)) memory.set(key, req.result);
        };
      }
    });
  } catch {
    /* Private browsing or storage disabled. Fall back to memory. */
  }
}

async function write(items) {
  if (!items.length) return;
  for (const [k, v] of items) memory.set(k, v);
  const db = await database();
  if (!db) return;
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('history', 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = reject;
      const store = tx.objectStore('history');
      for (const [key, value] of items) store.put(value, key);
    });
  } catch {
    /* Storage quota exhausted. Keep the working set in memory. */
  }
}

function once(key, load) {
  if (!inflight.has(key))
    inflight.set(
      key,
      Promise.resolve()
        .then(load)
        .finally(() => inflight.delete(key)),
    );
  return inflight.get(key);
}

export async function loadUniverse(source, request) {
  const key = 'master:v1:' + source;
  await read([key]);
  const cached = memory.get(key);
  if (cached?.expires > Date.now()) return cached.stocks;
  return once(key, async () => {
    const { stocks } = await request('universe', {});
    if (!stocks?.length) throw new Error('NSE stock list unavailable');
    await write([[key, { stocks, expires: Date.now() + day }]]);
    return stocks;
  });
}

// The monthly cutoff is part of validation rather than the key, so rollover
// replaces obsolete histories instead of growing storage each month.
export async function loadHistories({
  symbols,
  through,
  source,
  full,
  request,
  single,
  cancelled,
  progress,
  retry = false,
  alreadyLoaded,
}) {
  const key = (s) => 'daily:v1:' + source + ':' + s;
  const unique = [...new Set(symbols)];
  await read(unique.map(key));
  const results = new Map(),
    pending = [];
  for (const s of unique) {
    const hit = memory.get(key(s));
    if (
      hit?.through === through &&
      (!hit.expires || hit.expires > Date.now()) &&
      (!full || (hit.bars?.length && !hit.windowed) || hit.unavailable) &&
      !(retry && !alreadyLoaded?.has(s) && (hit.unavailable || hit.limited || hit.short))
    )
      results.set(s, hit);
    else pending.push(s);
  }
  const cached = results.size;
  const update = () => progress?.({ done: results.size, total: unique.length, cached });
  update();
  const size = request ? 24 : 1;
  const batches = [];
  for (let i = 0; i < pending.length; i += size) batches.push(pending.slice(i, i + size));
  const queue = batches.values();
  let throttled = false;
  async function worker() {
    for (const batch of queue) {
      if (cancelled?.() || throttled) return;
      const id = [source, through, full, ...batch].join('|');
      const entries = await once(id, async () => {
        let records;
        if (request) {
          const data = await request('batch', { symbols: batch.join(','), full: full ? '1' : '0' });
          if (data.through !== through || !Array.isArray(data.records))
            throw new Error('Replay cutoff mismatch');
          records = data.records;
        } else {
          const symbol = batch[0];
          const row = await single(symbol);
          records = [{ ...row, symbol }];
        }
        const items = [];
        for (const symbol of batch) {
          const row = records.find((r) => r.symbol === symbol);
          if (!row || row.throttled) continue;
          const unavailable =
            row.unavailable || !Array.isArray(row.bars) || (!row.bars.length && (full || row.dates?.length));
          const value = unavailable
            ? { symbol, through, unavailable: true, expires: Date.now() + 30 * 60000 }
            : { ...row, through, expires: row.limited ? Date.now() + day : null };
          items.push([key(symbol), value]);
        }
        await write(items);
        return items.map(([, v]) => v);
      });
      if (entries.length !== batch.length) throttled = true;
      for (const entry of entries) results.set(entry.symbol, entry);
      if (!cancelled?.()) update();
    }
  }
  // Pipeline market batches so slow symbols and IndexedDB writes don't idle
  // the server's bounded pool. Keep large full-history responses sequential.
  const workers = request ? (full ? 1 : 2) : 4;
  await Promise.all(Array.from({ length: workers }, worker));
  return { results, cached, throttled };
}
