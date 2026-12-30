// src/services/api.js
import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

// Endpoints where a 401 is a *result* (bad credentials, expired reset token…)
// rather than an expired session. These must surface their error to the form
// instead of hard-redirecting — previously a failed login reloaded /login
// before the "Invalid credentials" message could ever render.
const AUTH_ENDPOINTS = ['/auth/login', '/auth/signup', '/auth/google', '/auth/forgot-password', '/auth/reset-password'];

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      const isAuthCall = AUTH_ENDPOINTS.some((p) => url.includes(p));
      const brokerRejected = error.response?.data?.error === 'BROKER_AUTH';
      if (!isAuthCall && !brokerRejected) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

export const authAPI = {
  login:      (email, password) => api.post('/auth/login',  { email, password }),
  signup:     (email, password) => api.post('/auth/signup', { email, password }),
  upstoxStatus: ()              => api.get('/auth/upstox/status'),
  // Authenticated: returns an authorize URL whose signed `state` binds the
  // resulting broker session to THIS user. A plain <a href> can't do that — it
  // sends no Authorization header, which is how the session became unowned.
  upstoxLinkUrl: ()             => api.get('/auth/upstox/link'),
  upstoxLogout: ()              => api.post('/auth/upstox/logout'),
  googleAuth:      (credential)       => api.post('/auth/google', { credential }),
  forgotPassword:  (email)             => api.post('/auth/forgot-password', { email }),
  resetPassword:   (token, password)   => api.post('/auth/reset-password', { token, password }),
  submitFeedback:  (data)              => api.post('/feedback', data),
};

export const backtestAPI = {
  intraday:  (body) => api.post('/backtest/intraday', body),
  run:      (params)             => api.post('/backtest', params),
  getRuns:  (symbol, limit = 10) => {
    const params = { limit };
    if (symbol) params.symbol = symbol;
    return api.get('/backtest/runs', { params });
  },
  getTrades: (runId) => api.get(`/backtest/runs/${runId}/trades`),
};

export const signalAPI = {
  get:      (symbol, strategy = 'AGGREGATED') =>
    api.get(`/signal/${symbol}`, { params: { strategy } }),
  history:  (symbol, limit = 50) =>
    api.get(`/signal/history/${symbol}`, { params: { limit } }),
  describe: () => api.get('/signal/describe'),
};

export const tradeAPI = {
  getOrders:    (limit = 50) => api.get('/trade/orders', { params: { limit } }),
  getPortfolio: ()           => api.get('/trade/portfolio'),
  placeOrder:   (body)       => api.post('/trade/order', body),
};

export const tradeJournalAPI = {
  list:      (params = {}) => api.get('/trade-journal', { params }),
  create:    (body)        => api.post('/trade-journal', body),
  update:    (id, body)    => api.put(`/trade-journal/${id}`, body),
  remove:    (id)          => api.delete(`/trade-journal/${id}`),
  analytics: ()            => api.get('/trade-journal/analytics'),
};

export const screenerAPI = {
  run:   (params = {}) => api.get('/screener',          { params }),
  score: (symbol)      => api.get(`/screener/score/${symbol}`),
};

export const simAPI = {
  // Simulation engine
  getSignals:   (symbols) => api.get('/sim/signals', {
    params: symbols?.length ? { symbols: symbols.join(',') } : {},
  }),
  getEquity:    ()        => api.get('/sim/equity'),
  getTrades:    (limit)   => api.get('/sim/trades', { params: { limit: limit || 50 } }),
  getStatus:    ()        => api.get('/sim/status'),
  startEngine:  (opts)    => api.post('/sim/engine/start',    opts || {}),
  stopEngine:   ()        => api.post('/sim/engine/stop'),
  addSymbol:    (symbol)  => api.post('/sim/watchlist/add',    { symbol }),
  removeSymbol: (symbol)  => api.post('/sim/watchlist/remove', { symbol }),

  // Manual portfolio — user-defined capital
  getPortfolio: ()        => api.get('/sim/portfolio'),
  start:        (capital) => api.post('/sim/start', { capital }),
  reset:        ()        => api.post('/sim/reset'),
  exitAll:      ()        => api.post('/sim/exit-all'),
  exitOne:      (symbol)  => api.post('/sim/exit-one', { symbol }),
};

export const marketAPI = {
  getQuote:  (symbol) => api.get(`/data/quote/${symbol}`),
  getStoredPrices: (symbol, limit) => api.get(`/data/prices/${symbol}`, { params: { limit } }),
  getCandles: (symbol, params) => api.get(`/data/candles/${symbol}`, { params }),
  getHealth: ()       => api.get('/data/health'),
  getMarketStatus: () => api.get('/data/market-status'),
  getIndices: ()      => api.get('/data/indices'),
  getLastCloses: (symbols) => api.get('/data/last-closes', { params: { symbols: symbols.join(',') } }),
  spreads:   (params) => api.get('/data/spread', { params }),
};

export const swingAPI = {
  state:   () => api.get('/swing/scan'),
  run:     () => api.post('/swing/scan/run'),
  history: (limit) => api.get('/swing/history', { params: { limit } }),
  replay: (resource, params) => api.get('/swing/replay/' + resource, { params, timeout: 90000 }),
  // refresh: false | true (pending only) | 'all' (re-score everything)
  simulationBars: symbol => api.get('/swing/simulation-bars/' + encodeURIComponent(symbol)),
  scorePerformance: () => api.post('/swing/performance/score'),
  performance: (refresh) => api.get('/swing/performance', { timeout: refresh ? 180000 : 30000, params: refresh ? { refresh: refresh === 'all' ? 'all' : 1 } : {} }),
};

export const manualTradeAPI = {
  place: (symbol, action, qty) =>
    api.post('/trade/manual', { symbol, action, qty }),
};

export default api;

// ── Live trading API ──────────────────────────────────────────────────────────
export const liveAPI = {
  status:      ()           => api.get('/live/status'),
  setMode:     (mode)       => api.post('/live/mode', { mode }),
  placeOrder:  (body)       => api.post('/live/order', body),
  charges:     (body)       => api.post('/live/charges', body),
  cancelOrder: (id)         => api.delete(`/live/order/${id}`),
  positions:   ()           => api.get('/live/positions'),
  orders:      ()           => api.get('/live/orders'),
  funds:       ()           => api.get('/live/funds'),
  // Broker (Upstox) connection — Phase 1
  diagnostics:      ()      => api.get('/live/diagnostics'),
  executionQuality: ()      => api.get('/live/execution-quality'),
  brokerStatus:     ()      => api.get('/live/broker/status'),
  brokerReconnect:  ()      => api.post('/live/broker/reconnect'),
  brokerDisconnect: ()      => api.post('/live/broker/disconnect'),
  brokerRefresh:    ()      => api.post('/live/broker/refresh'),
  // Portfolio / funds / positions / risk — Phase 3
  fundsNormalized:  ()      => api.get('/live/funds/normalized'),
  holdings:         ()      => api.get('/live/holdings'),
  exitPosition:     (symbol) => api.post('/live/positions/exit', { symbol }),
  risk:             ()      => api.get('/live/risk'),
  setRisk:          (body)  => api.put('/live/risk', body),
  killSwitch:       (engaged) => api.post('/live/kill-switch', { engaged }),
  emergencyStop:    ()      => api.post('/live/emergency/stop'),
  squareOffAll:     ()      => api.post('/live/emergency/square-off'),
  cancelAllOrders:  ()      => api.post('/live/emergency/cancel-all'),
};
