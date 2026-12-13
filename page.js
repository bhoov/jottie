// Preserve the requested path for relative assets. Only relay reads to the one configured local origin.
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'

const assets = new Set(['mount.js', 'review.js', 'review-sync.js', 'review-backup.js', 'review.css'])

export function clientAsset(route, path, send) {
  if (!route.startsWith(path)) return false
  const name = route.slice(path.length)
  if (!assets.has(name)) return false
  send(200, readFileSync(new URL(name, import.meta.url)), name.endsWith('.css') ? 'text/css' : 'text/javascript')
  return true
}

// Do not pass credentials, cookies, redirects or requests that change the application to a development server.
export async function pageResponse(upstream, route) {
  const url = new URL(upstream.origin + route)
  if (url.origin !== upstream.origin) throw Error('Invalid local path')
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
}

export async function serveAsset(upstream, req, res, send) {
  if (req.headers['sec-fetch-site'] !== 'same-origin' || req.headers['sec-fetch-mode'] === 'navigate') return send(404)
  const response = await pageResponse(upstream, req.url)
  if (!response.ok || !response.body) return send(404)
  const type = response.headers.get('content-type') || 'application/octet-stream'
  if (type.includes('text/html')) return send(404)
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res)
}

export function inject(html, state, path) {
  const data = JSON.stringify(state).replaceAll('<', '\\u003c')
  let tags = '<script type="application/json" id="bloggie-review-data">' + data + '</script>'
  if (path) {
    tags += '<link rel="stylesheet" href="' + path + 'review.css">'
    tags += '<script type="module" src="' + path + 'mount.js"></script>'
  }
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, () => tags + '</head>')
  if (/<body[\s>]/i.test(html)) return html.replace(/<body[\s>]/i, match => tags + match)
  return tags + html
}
