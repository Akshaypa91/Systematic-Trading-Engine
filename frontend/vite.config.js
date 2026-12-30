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
      server.middlewares.use('/__replay', async (req, res) => {
        if (req.method !== 'GET' || !local.has(req.socket.remoteAddress) ||
            req.headers['x-local-replay'] !== '1' ||
            (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
          res.writeHead(403).end()
          return
        }
        res.setHeader('Content-Type', 'application/json')
        try {
          const { pathname, searchParams } = new URL(req.url, 'http://localhost')
          if (pathname === '/universe') {
            const { replayUniverse } = require('../backend/src/services/swingUniverse.js')
            res.end(JSON.stringify({ stocks: await replayUniverse() }))
            return
          }
          if (pathname === '/batch') {
            const { replayBatch } = require('../backend/src/services/swingReplay.js')
            res.end(JSON.stringify(await replayBatch(Object.fromEntries(searchParams))))
            return
          }
          if (!pathname.startsWith('/history/')) {
            res.writeHead(404).end()
            return
          }
          const { replayBars } = require('../backend/src/services/swingHistory.js')
          const data = await replayBars(decodeURIComponent(pathname.slice('/history/'.length)))
          res.end(JSON.stringify(data))
        } catch {
          res.writeHead(502).end(JSON.stringify({ source: 'NONE', candles: [] }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), replayHistory()],
})
