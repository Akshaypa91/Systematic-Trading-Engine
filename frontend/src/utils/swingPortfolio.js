import { evaluateSwing, sma } from './swingStrategy.js';

const round = (n) => Math.round(n * 100) / 100;
const day = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export function completedDate(now = Date.now()) {
  const ist = new Date(now + 330 * 60000);
  return iso(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 0));
}

export const variants = {
  original: { name: 'Original', steady: false, netRisk: false },
  steady: { name: 'Steady momentum', steady: true, netRisk: false },
  costs: { name: 'Net reward filter', steady: false, netRisk: true },
  combined: { name: 'Both filters', steady: true, netRisk: true },
  runner: { name: 'ATR runner', netRisk: true, runner: true },
  retest: { name: 'Breakout retest', netRisk: true, retest: true },
  nr7: { name: 'NR7 continuation', netRisk: true, runner: true, nr7: true },
  nr7Gap: { name: 'NR7 gap', netRisk: true, runner: true, nr7: true, gap: true },
  consensus: { name: 'Multi-strategy', netRisk: true, runner: true, consensus: true, gap: true },
};

// Anchor all three horizons to the close BEFORE the breakout. They make up
// one trend vote, so correlated lookbacks cannot outvote price and volume.
export function trendReturns(past) {
  if (past.length < 128) return null;
  return [21, 63, 126].map((n) => past.at(-2).c / past.at(-2 - n).c - 1);
}

// Research variant inspired by Da, Gurun & Warachka (2014). Our fixed
// quarter window and best-day exclusion are hypotheses, not the paper's rule.
// Measure 63 daily returns ending the session BEFORE the breakout.
export function continuity(past) {
  const window = past.slice(-65, -1);
  if (window.length !== 64) return null;
  let up = 0,
    down = 0,
    best = 1;
  for (let i = 1; i < window.length; i++) {
    const ratio = window[i].c / window[i - 1].c;
    if (ratio > 1) up++;
    if (ratio < 1) down++;
    best = Math.max(best, ratio);
  }
  const remaining = window.at(-1).c / window[0].c / best - 1;
  return { up, down, remaining, pass: up > down && remaining > 1e-10 };
}

// Screen with only the candles known at signal close. Future bars are accessed
// separately by the execution loop, never by the ranking function.
export function prepare(signals, series, through = completedDate()) {
  const sessions = new Set();
  const books = new Map();
  for (const [symbol, bars] of series) {
    const book = new Map();
    for (const b of bars) {
      const d = String(b.t).slice(0, 10);
      if (!/^\d{4}-\d\d-\d\d$/.test(d) || d > through) continue;
      if (
        ![b.o, b.h, b.l, b.c, b.v].every(Number.isFinite) ||
        b.l <= 0 ||
        b.v < 0 ||
        b.h < Math.max(b.o, b.c) ||
        b.l > Math.min(b.o, b.c)
      )
        continue;
      book.set(d, b);
      sessions.add(d);
    }
    books.set(symbol, book);
  }
  const plans = signals
    .filter((s) => s.date <= through)
    .map(({ symbol, date, segment, lot }) => {
      const plan = { symbol, date, segment, lot };

      const book = books.get(symbol);
      if (!book?.has(date)) return { ...plan, missing: 'Signal candle unavailable' };
      const cutoff = iso(Date.parse(date) - 400 * day);
      const past = [...book.keys()]
        .filter((d) => d <= date && d >= cutoff)
        .sort()
        .map((d) => book.get(d));
      const r = evaluateSwing(past);
      if (!r.ok) return { ...plan, missing: r.reason };
      const checks = r.checks.map((c) => (c.pass ? '✓ ' : '× ') + c.label + ' · ' + c.detail);
      if (r.verdict !== 'BREAKOUT')
        return {
          ...plan,
          checks,
          reject:
            'Failed ' +
            r.checks
              .filter((c) => !c.pass)
              .map((c) => c.label)
              .join(', '),
        };
      const volume = past.at(-1).v;
      const factors = [
        r.close / r.high52Prev - 1,
        volume /
          sma(
            past.map((b) => b.v),
            50,
          ),
        r.sma50 / r.sma200 - 1,
        r.levels.rr1,
        volume * r.close,
      ];
      return {
        ...plan,
        checks,
        factors,
        continuity: continuity(past),
        trend: trendReturns(past),
        entry: round(r.levels.entry),
        stop: round(r.levels.sl),
        target: round(r.levels.t1),
        t2: round(r.levels.t2),
        pivot: r.high52Prev,
        atr: r.atr,
        ranges: past.slice(-6).map((b) => round(b.h - b.l)),
      };
    });
  return { plans, books, sessions: [...sessions].sort(), through };
}

// Delivery cost estimates, in rupees. Slippage is included in fill prices.
function legacyFee(value, sell = false) {
  const brokerage = Math.min(20, value * 0.0003);
  return round(
    (brokerage + value * 0.0000335) * 1.18 +
      value * (0.001 + 0.000001 + (sell ? 0 : 0.00015)) +
      (sell ? 13.5 : 0),
  );
}
// Standard delivery estimate from https://upstox.com/brokerage-charges/.
// Reserve delivery costs when sizing. If closed the same day, settle both
// sides as intraday and refund the excess reservation to simulated cash.
function nseFee(value, sell, sameDay, zerodha) {
  const brokerage = sameDay ? Math.min(20, value * (zerodha ? 0.0003 : 0.001)) : zerodha ? 0 : 20;
  const dp = sell && !sameDay ? (zerodha ? 13 : 20) : 0;
  const statutory = sameDay ? (sell ? 0.00025 : 0.00003) : 0.001 + (sell ? 0 : 0.00015);
  const exchangeAndIpft = value * 0.0000307;
  const sebi = value * 0.000001;
  return round((brokerage + dp + exchangeAndIpft) * 1.18 + value * statutory + sebi * (zerodha ? 1.18 : 1));
}

// Current estimates applied uniformly to the replay, not historical contract notes.
export const feeModels = {
  upstox: {
    name: 'Upstox',
    url: 'https://upstox.com/brokerage-charges/',
    description:
      'Delivery brokerage ₹20 per order and ₹20 DP per sale, plus GST. Intraday brokerage 0.1% capped at ₹20 per order.',
    fee: (value, sell, sameDay) => nseFee(value, sell, sameDay, false),
  },
  zerodha: {
    name: 'Zerodha',
    url: 'https://zerodha.com/charges/',
    description:
      'Zero delivery brokerage and ₹15.34 DP including GST per sale. Intraday brokerage 0.03% capped at ₹20 per order.',
    fee: (value, sell, sameDay) => nseFee(value, sell, sameDay, true),
  },
  legacy: {
    name: 'Legacy',
    description:
      'Previous simulation assumptions. Brokerage 0.03% capped at ₹20 per order and ₹13.50 per sale, including same-day exits.',
    fee: legacyFee,
  },
};

// A retest can be confirmed only at the close. Schedule the next open,
// without consulting that session's range or any later prices.
function retestSession(p, dates, first, book) {
  for (let i = first; i < first + 3; i++) {
    if (!dates[i]) {
      p.reason = 'Waiting for a completed retest session';
      return;
    }
    const b = book?.get(dates[i]);
    if (!b) {
      p.status = 'Missing';
      p.reason = 'Missing retest candle';
      return;
    }
    if (b.l <= p.stop || b.h >= p.target) {
      p.status = 'Skipped';
      p.reason = 'Stop or T2 reached before retest confirmation';
      return;
    }
    if (b.l <= p.pivot + 0.25 * p.atr && b.c > p.pivot) {
      p.confirmed = dates[i];
      p.stop = Math.max(p.stop, round(b.l * 0.995));
      p.reason = 'Retest confirmed, waiting for next open';
      return dates[i + 1];
    }
  }
  p.status = 'Skipped';
  p.reason = 'No close above the breakout level after a pullback within three sessions';
}

// Look for a seven-session range contraction AFTER the initial breakout.
// The high and low are only actionable once the narrow day has closed.
function consolidationSession(p, dates, first, book, consensus) {
  if (p.ranges?.length !== 6) {
    p.status = 'Missing';
    p.reason = 'Missing pre-breakout ranges';
    return;
  }
  if (consensus && (p.trend?.length !== 3 || !p.trend.every(Number.isFinite))) {
    p.status = 'Missing';
    p.reason = 'Missing prior momentum history';
    return;
  }
  const prior = [...p.ranges];
  for (let i = first; i < first + 5; i++) {
    if (!dates[i]) {
      p.reason = consensus ? 'Waiting for two confirmations' : 'Waiting for a narrow range day';
      return;
    }
    const b = book?.get(dates[i]);
    if (!b) {
      p.status = 'Missing';
      p.reason = 'Missing consolidation candle';
      return;
    }
    if (b.l <= p.stop || b.c < p.pivot) {
      p.status = 'Skipped';
      p.reason = 'Breakout failed before consolidation';
      return;
    }
    const range = round(b.h - b.l);
    const narrow = range > 0 && range < Math.min(...prior);
    if (consensus) {
      const prev = book.get(dates[i - 1]);
      if (!prev) {
        p.status = 'Missing';
        p.reason = 'Missing previous session for volume comparison';
        return;
      }
      const pullback = b.c < prev.c && b.v > 0 && b.v < prev.v;
      const momentum = p.trend.every((r) => r > 0);
      p.votes = {
        date: dates[i],
        count: [narrow, pullback, momentum].filter(Boolean).length,
        narrow,
        pullback,
        momentum,
        range,
        priorMin: Math.min(...prior),
        close: b.c,
        previousClose: prev.c,
        volume: b.v,
        previousVolume: prev.v,
      };
    }
    // Lock the first qualifying close, even if the following open misses.
    if (consensus ? p.votes.count >= 2 : narrow) {
      p.confirmed = dates[i];
      p.entry = round(b.h * 1.001);
      p.stop = Math.max(p.stop, round(b.l * 0.999));
      p.t1 = round(p.entry + 1.5 * p.atr);
      p.target = round(p.entry + 3 * p.atr);
      p.reason = consensus
        ? 'Two or more checks passed, waiting for next open'
        : 'Narrow range confirmed, waiting for next session';
      return dates[i + 1];
    }
    prior.shift();
    prior.push(range);
  }
  p.status = 'Skipped';
  p.reason = consensus
    ? 'Fewer than two checks passed together in five sessions'
    : 'No seven-session range contraction in five sessions';
}

const sellFill = (price) => round(price * 0.9995);
const sum = (items, fn) => items.reduce((a, b) => a + fn(b), 0);

function rank(list) {
  const weights = [25, 25, 20, 20, 10];
  for (const p of list) {
    p.score = round(
      sum(weights, (w) => w) -
        weights.reduce(
          (s, w, i) =>
            s +
            (w * list.filter((other) => other.factors[i] > p.factors[i]).length) /
              Math.max(1, list.length - 1),
          0,
        ),
    );
  }
  list.sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol));
  list.forEach((p, i) => {
    p.rank = i + 1;
  });
}

export function simulate(
  { plans, books, sessions, through, start: replayStart, unavailable },
  capital,
  mode,
  variant = 'original',
  feeModel = 'legacy',
  entryBps = 5,
) {
  if (!Number.isFinite(entryBps) || entryBps < 0 || entryBps > 10000)
    throw new RangeError('Invalid entry slippage');
  if (!Object.hasOwn(feeModels, feeModel)) throw new RangeError('Unknown fee model');
  const fee = feeModels[feeModel].fee;
  if (!Object.hasOwn(variants, variant)) throw new RangeError('Invalid replay variant');
  const policy = variants[variant];
  if (
    !Number.isFinite(capital) ||
    capital < 1 ||
    capital > 1e9 ||
    !['reset', 'compound', 'add'].includes(mode)
  )
    throw new RangeError('Invalid simulation settings');
  const log = plans.map((p) => ({
    ...p,
    status: p.missing ? 'Missing' : p.reject ? 'Skipped' : 'Waiting',
    reason: p.missing || p.reject || p.waiting || 'Awaiting next session',
  }));
  const months = [],
    curve = [];
  if (!log.length) return { log, months, curve };
  const start =
    replayStart?.slice(0, 7) ??
    log
      .map((p) => p.date)
      .sort()[0]
      .slice(0, 7);
  const dates = sessions.filter((d) => d >= start && d <= through);
  const orders = new Map();
  for (const p of log) {
    if (!p.factors) continue;
    if (['BE', 'BZ', 'ST', 'SZ'].includes(p.segment)) {
      p.status = 'Skipped';
      p.reason = 'Trade-for-trade series cannot model same-day stop exits';
      continue;
    }
    if (policy.steady && !p.continuity?.pass) {
      p.status = p.continuity ? 'Skipped' : 'Missing';
      p.reason = !p.continuity
        ? 'Missing pre-breakout returns'
        : p.continuity.up <= p.continuity.down
          ? 'Up days did not outnumber down days'
          : 'No gain after removing the strongest day';
      continue;
    }
    if (policy.runner || policy.retest) {
      if (!(
        p.t2 > p.target &&
        p.atr > 0 &&
        (!(policy.retest || policy.nr7 || policy.consensus) || p.pivot > 0)
      )) {
        p.status = 'Missing';
        p.reason = 'Missing breakout levels';
        continue;
      }
      p.t1 = p.target;
      p.target = p.t2;
    }
    const first = dates.findIndex((d) => d > p.date);
    if (first < 0) {
      if (Date.parse(through) - Date.parse(p.date) > 7 * day) {
        p.status = 'Missing';
        p.reason = 'No subsequent session available';
      }
      continue;
    }
    const next =
      policy.nr7 || policy.consensus
        ? consolidationSession(p, dates, first, books.get(p.symbol), policy.consensus)
        : policy.retest
          ? retestSession(p, dates, first, books.get(p.symbol))
          : dates[first];
    if (!next) continue;
    if (!orders.has(next)) orders.set(next, []);
    orders.get(next).push(p);
  }
  let cash = 0,
    positions = [],
    peak = 0,
    previousNet = 0,
    drawdown = 0,
    missing = false;
  const equity = () => round(cash + sum(positions, (p) => p.mark * p.qty));
  for (
    let month = start;
    month <= through.slice(0, 7);
    month = iso(Date.parse(month + '-01') + 32 * day).slice(0, 7)
  ) {
    if (mode === 'reset') {
      cash = 0;
      peak = 0;
    }
    const deposit = month === start || mode !== 'compound' ? capital : 0;
    cash = round(cash + deposit);
    peak += deposit;
    const opening = equity();
    const days = dates.filter((d) => d.startsWith(month));
    let halted = false;
    const floor = opening * 0.95;
    for (const d of days) {
      const list = orders.get(d) || [];
      rank(list);
      // Reserve funds before processing any intraday exits.
      for (const p of list) {
        const bar = books.get(p.symbol)?.get(d);
        p.attempt = d;
        p.status = 'Skipped';
        if (!bar) {
          p.status = 'Missing';
          p.reason = 'Missing next session';
          continue;
        }
        if (halted || equity() <= floor) {
          p.reason = 'Monthly loss limit reached';
          continue;
        }
        if (positions.length >= 4) {
          p.reason = 'Four positions already open';
          continue;
        }
        if (positions.some((x) => x.symbol === p.symbol)) {
          p.reason = 'Already holding this stock';
          continue;
        }
        // Use the first opening print only. A later high cannot qualify a gap.
        // Set the stop BEFORE sizing, then reserve the full delivery round trip.
        if (policy.gap) {
          p.openPrice = bar.o;
          if (bar.o < p.entry || bar.o >= p.t1) {
            p.reason =
              bar.o < p.entry
                ? policy.consensus
                  ? 'Open below confirmation trigger'
                  : 'Open below NR7 trigger'
                : 'Open already reached T1';
            continue;
          }
          p.rangeStop = p.stop;
          p.stop = Math.max(p.stop, round(bar.o - 0.25 * p.atr));
          if (p.stop >= bar.o) {
            p.reason = 'No room for a stop below the open';
            continue;
          }
        }
        if (bar.o <= p.stop || bar.o >= p.target) {
          p.reason = 'Open outside stop and target';
          continue;
        }
        if (policy.retest && bar.o < p.pivot) {
          p.reason = 'Opened below the reclaimed breakout level';
          continue;
        }
        if (!policy.retest && !policy.gap && bar.h < p.entry) {
          p.reason = 'Next session never reached entry';
          continue;
        }
        const reference = policy.retest ? bar.o : Math.max(bar.o, p.entry);
        const fill = round(reference * (1 + entryBps / 10000));
        if (policy.gap && fill >= p.t1) {
          p.reason = 'Estimated entry after slippage reached T1';
          continue;
        }
        const base = equity();
        const reserved = sum(positions, (x) =>
          Math.max(x.risk, x.mark * x.qty - sellFill(x.stop) * x.qty + fee(sellFill(x.stop) * x.qty, true)),
        );
        const budget = Math.min(base * 0.01, base * 0.03 - reserved, base - floor - reserved);
        const allocation = Math.min(cash, base * 0.25);
        const cost = (q) => round(fill * q + fee(fill * q));
        const loss = (q) => round(cost(q) - sellFill(p.stop) * q + fee(sellFill(p.stop) * q, true));
        let lo = 0,
          hi = Math.floor(allocation / fill);
        while (lo < hi) {
          const q = Math.ceil((lo + hi) / 2);
          if (cost(q) <= allocation && loss(q) <= budget) lo = q;
          else hi = q - 1;
        }
        const lot = p.lot || 1;
        const qty = Math.floor(lo / lot) * lot;
        p.budget = round(budget);
        p.cap = round(allocation);
        if (!qty) {
          p.reason =
            (lot > 1 ? 'One lot of ' + lot + ' shares' : 'One share') +
            (cost(lot) > allocation ? ' exceeds cash or 25% cap' : ' exceeds remaining risk budget');
          continue;
        }
        const targetValue = sellFill(p.target) * qty;
        p.netReward = round(targetValue - fee(targetValue, true) - cost(qty));
        p.netLoss = loss(qty);
        if (p.netReward <= 0) {
          p.reason = 'Target cannot cover estimated costs';
          continue;
        }
        if (policy.netRisk && p.netReward < p.netLoss) {
          p.reason = 'Net target gain below planned stop loss after costs';
          continue;
        }
        Object.assign(p, {
          qty,
          fill,
          mark: fill,
          invested: cost(qty),
          slippage: round((fill - reference) * qty),
          initialStop: p.stop,
          risk: loss(qty),
          fees: fee(fill * qty),
          held: 0,
          status: 'Open',
          reason: [
            'All eight rules passed.',
            policy.steady && 'Steady momentum confirmed.',
            policy.nr7 && 'Price broke above the narrowest range in seven sessions.',
            policy.consensus && p.votes.count + ' of 3 checks passed on ' + p.votes.date + '.',
            policy.gap &&
              'The session opened above the confirmation high and below T1. The stop is at most one quarter of the signal ATR below the open.',
            policy.retest && 'Breakout level reclaimed. Entered at the following open.',
            policy.runner && 'T2 used for risk screening. Exit follows a rising stop.',
            policy.netRisk && 'Net reward covers planned stop loss.',
            lot > 1
              ? 'Sized in lots of ' + lot + ' within cash and risk limits.'
              : 'Largest whole-share quantity within cash and risk limits.',
          ]
            .filter(Boolean)
            .join(' '),
        });
        cash = round(cash - p.invested);
        positions.push(p);
      }
      for (const p of [...positions]) {
        const b = books.get(p.symbol).get(d);
        const reset = mode === 'reset' && d === days.at(-1);
        if (!b) {
          missing = true;
          p.stale = true;
          if (!reset) continue;
        }
        if (b) {
          p.mark = b.c;
          p.held++;
        }
        let price, exit;
        if (b && b.o <= p.stop) {
          price = b.o;
          exit = 'Gap below stop';
        } else if (!policy.runner && b && b.o >= p.target) {
          price = p.target;
          exit = 'Target at open';
        } else if (b && b.l <= p.stop) {
          price = p.stop;
          exit = p.stop > p.initialStop ? 'Trailing stop hit' : 'Stop hit · stop first on ambiguous bars';
        } else if (!policy.runner && b && b.h >= p.target) {
          price = p.target;
          exit = policy.retest ? 'Target 2 reached' : 'Target 1 reached';
        } else if (p.held >= (policy.runner ? 15 : 5) || reset) {
          price = p.mark;
          exit = !b
            ? 'Reset estimate using last available mark'
            : reset
              ? 'Monthly reset'
              : policy.runner
                ? 'Fifteen sessions elapsed'
                : 'Five sessions elapsed';
        }
        if (!exit) {
          // Never trigger a stop with the same candle used to set it.
          if (policy.runner && b && b.c >= p.t1) {
            p.stop = Math.max(p.stop, p.fill, round(b.c - 2 * p.atr));
          }
          continue;
        }
        const sameDay = p.attempt === d;
        const sold = sellFill(price),
          value = sold * p.qty;
        const charges = fee(value, true, sameDay);
        const buyFee = fee(p.fill * p.qty, false, sameDay);
        const refund = round(p.fees - buyFee);
        p.invested = round(p.invested - refund);
        cash = round(cash + refund + value - charges);
        Object.assign(p, {
          status: 'Closed',
          sold,
          slippage: round(p.slippage + (price - sold) * p.qty),
          exit,
          exitDate: d,
          fees: round(buyFee + charges),
          pnl: round(value - charges - p.invested),
        });
        positions = positions.filter((x) => x !== p);
      }
      const balance = equity();
      if (balance <= floor) halted = true;
      peak = Math.max(peak, balance);
      drawdown = Math.max(drawdown, 100 * (1 - balance / peak));
      curve.push({ date: d, equity: balance, net: round(previousNet + balance - opening) });
    }
    const end = equity();
    previousNet = round(previousNet + end - opening);
    const closed = log.filter((p) => p.exitDate?.startsWith(month));
    months.push({
      month,
      opening,
      deposit,
      end,
      pnl: round(end - opening),
      pct: opening ? 100 * (end / opening - 1) : 0,
      trades: log.filter((p) => p.qty && p.attempt.startsWith(month)).length,
      wins: closed.filter((p) => p.pnl > 0).length,
      losses: closed.filter((p) => p.pnl < 0).length,
      flat: closed.filter((p) => p.pnl === 0).length,
      halted,
    });
  }
  // A hypothetical later delivery sale at the last mark. Keep it separate
  // from the ledger so no cash or exit is booked before it actually occurs.
  for (const p of positions) {
    p.pnl = round(p.qty * p.mark - p.invested);
    const sale = sellFill(p.mark) * p.qty;
    p.exitCost = round(p.qty * p.mark - sale + fee(sale, true));
  }
  return {
    months,
    curve,
    log,
    drawdown,
    cash,
    partial: !!unavailable || missing || log.some((p) => p.missing || p.status === 'Missing'),
    net: round(sum(months, (m) => m.pnl)),
    deposits: round(sum(months, (m) => m.deposit)),
    fees: round(sum(log, (p) => p.fees || 0)),
    openExitCost: round(sum(positions, (p) => p.exitCost)),
    slippage: round(sum(log, (p) => p.slippage || 0)),
  };
}
