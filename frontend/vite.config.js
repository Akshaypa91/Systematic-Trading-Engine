import { defineConfig } from 'vite'
import { createRequire } from 'node:module'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Local development may point at an older hosted API. Only serve public,
// completed-month history on loopback. Never forward cookies or app tokens.
function replayHistory() {
  return {
    name: 'local-replay-history',
    apply: 'serve',
    configureServer(server) {
      const local = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
      const require = createRequire(import.meta.url)
      server.middlewares.use('/__replay/history', async (req, res) => {
        if (req.method !== 'GET' || !local.has(req.socket.remoteAddress) ||
            req.headers['x-local-replay'] !== '1' ||
            (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
          res.writeHead(403).end()
          return
        }
        res.setHeader('Content-Type', 'application/json')
        try {
          const { replayBars } = require('../backend/src/services/swingHistory.js')
          const data = await replayBars(decodeURIComponent(req.url.slice(1)))
          res.end(JSON.stringify(data))
        } catch {
          res.end(JSON.stringify({ source: 'NONE', candles: [] }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), replayHistory()],
})
