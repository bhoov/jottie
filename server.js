// Serve only the private review export. Rebuilding the file updates the same phone link on reload.
import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { clientAsset, inject, pageResponse, serveAsset } from './page.js'
import { agentText } from './review-backup.js'

export function serveReview(file, {
  port = 0, path = '/review/' + randomBytes(16).toString('hex') + '/',
  feedback = join(dirname(file), 'feedback.json'), upstream, page: source, selector,
} = {}) {
  const resource = upstream && upstream.pathname + upstream.search
  const entry = upstream ? resource + (upstream.search ? '&' : '?') + '__review=' + path.split('/')[2] : path
  const read = () => existsSync(feedback) ? JSON.parse(readFileSync(feedback, 'utf8')) : { revision: 0, review: [] }

  const server = createServer(async (req, res) => {
    function send(code, body = '', type = 'text/plain') {
      res.writeHead(code, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(body)
    }
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/i.test(req.headers.host)) return send(403)
    const route = req.url.split('?')[0]
    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (source && clientAsset(route, path, send)) return
        const selected = upstream ? req.url === entry : route === path
        if (!selected) return upstream ? await serveAsset(upstream, req, res, send) : send(404)
        let html
        if (upstream) {
          const response = await pageResponse(upstream, resource)
          if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
            return send(502, 'Expected HTML from the dev server. Use the final URL after redirects.')
          }
          html = await response.text()
        } else html = readFileSync(file, 'utf8')
        const state = { ...read(), endpoint: path + 'feedback' }
        if (source) Object.assign(state, { page: source, selector })
        return send(200, inject(html, state, source && path), 'text/html')
      }
      if (route !== path + 'feedback' || req.method !== 'POST') return send(404)
      if (req.headers['content-type'] !== 'application/json' || req.headers['sec-fetch-site'] === 'cross-site') return send(403)
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 512 * 1024) return send(413)
        chunks.push(chunk)
      }
      let update
      try { update = JSON.parse(Buffer.concat(chunks).toString()) } catch { return send(400) }
      const { revision, review, page } = update || {}
      if (typeof page !== 'string' || !Array.isArray(review) || !review.every(validNote)) return send(400)
      // One synchronous read and atomic replacement keep simultaneous saves in order.
      const current = read()
      if ((source && source !== page) || (current.page && current.page !== page)) return send(409)
      if (JSON.stringify(review) === JSON.stringify(current.review)) return send(200, String(current.revision))
      if (revision !== current.revision) return send(409)
      const next = { page, revision: revision + 1, review, text: agentText(page, review) }
      const temp = feedback + '.' + randomUUID()
      writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
      renameSync(temp, feedback)
      send(200, String(next.revision))
    } catch (error) {
      if (res.headersSent) return res.destroy()
      send(500, upstream ? 'Check that the local app is running and reload.' : 'Could not load or save this review.')
    }
  })
  server.listen(port, '127.0.0.1', () => {
    server.reviewUrl = 'http://localhost:' + server.address().port + entry
    console.log(server.reviewUrl)
    console.log('Review file:', feedback)
  })
  return server
}

function validNote(note) {
  return typeof note?.location === 'string' && typeof note.original === 'string'
    && typeof note.comment === 'string' && (note.replacement === null || typeof note.replacement === 'string')
}
