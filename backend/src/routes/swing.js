// src/routes/swing.js — Fresh 52wk Breakout scan (strategy by Akshay Pagare)
'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const swingScan = require('../services/swingScanService');

const router = express.Router();

// Current scan state + cached results
router.get('/scan', requireAuth, (req, res) => {
  res.json({ success: true, ...swingScan.getState() });
});

// Kick off a background scan (no-op if one is already running)
router.post('/scan/run', requireAuth, async (req, res) => {
  const out = await swingScan.runScan();
  res.json({ success: true, ...out });
});

// Persisted signal history (deduped per day+symbol)
router.get('/history', requireAuth, async (req, res) => {
  try {
    const signals = await swingScan.getHistory({ limit: req.query.limit });
    res.json({ success: true, signals, replayHistory: true, replayBatch: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/replay/universe', requireAuth, async (req, res) => {
  try {
    res.json({ stocks: await require('../services/swingUniverse').replayUniverse() });
  } catch {
    res.status(503).json({error:'NSE instrument list unavailable'});
  }
});

router.get('/replay/batch', requireAuth, async (req, res) => {
  try {
    res.json(await require('../services/swingReplay').replayBatch(req.query));
  } catch (err) {
    res.status(err instanceof RangeError ? 400 : 502).json({ error:'Cannot load history batch' });
  }
});

// A full pre-signal lookback plus subsequent sessions, independent of broker login.
router.get('/simulation-bars/:symbol', requireAuth, async (req, res) => {
  try {
    res.json(await require('../services/swingHistory').replayBars(req.params.symbol.toUpperCase()));
  } catch (err) {
    res.status(err instanceof RangeError ? 400 : 502).json({ error: 'Daily history unavailable' });
  }
});

router.post('/performance/score', requireAuth, (req, res) => {
  const scoring = require('../services/swingOutcomes').startScoring();
  res.status(202).json({ success: true, scoring });
});

// Monthly win rate + expectancy over the recorded signals, scored against real
// prices. `?refresh=1` re-checks pending/open signals first (slower).
router.get('/performance', requireAuth, async (req, res) => {
  try {
    const outcomes = require('../services/swingOutcomes');
    // refresh=1 → score pending/open only. refresh=all → re-score everything,
    // which is what you want after changing the horizon.
    if (req.query.refresh === '1' || req.query.refresh === 'all') {
      await outcomes.evaluatePending({ force: req.query.refresh === 'all' });
    }
    res.json({ success: true, ...(await outcomes.getPerformance()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
