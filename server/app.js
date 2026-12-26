// Serves the page and the AI chat. --dev adds Vite for local work.
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { answer, chatReady } from './chat.js'
import { createChatLimits } from './limits.js'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.pbf': 'application/x-protobuf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
const MAX_BODY = 64 * 1024
// A public site shares one paid key between all visitors.
const reserve = process.env.RENDER === 'true' ? createChatLimits() : null
const dev =
  process.argv.includes('--dev') &&
  (await (
    await import('vite')
  ).createServer({ server: { middlewareMode: true }, appType: 'spa' }))

function json(res, data, status = 200, headers = {}) {
  res.writeHead(status, {
    'Content-Type': types['.json'],
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(JSON.stringify(data))
}

function sameSite(req) {
  if (!req.headers.origin) return true
  try {
    return new URL(req.headers.origin).host === req.headers.host
  } catch {
    return false
  }
}

async function readBody(req) {
  const parts = []
  let size = 0
  for await (const part of req) {
    if ((size += part.length) > MAX_BODY) return null
    parts.push(part)
  }
  return Buffer.concat(parts).toString('utf8')
}

async function chat(req, res) {
  if (req.method === 'GET') return json(res, { ready: chatReady() })
  if (req.method !== 'POST')
    return json(res, { error: 'Not allowed.' }, 405, { Allow: 'GET, POST' })
  if (
    !req.headers['content-type']?.startsWith('application/json') ||
    !sameSite(req)
  )
    return json(res, { error: 'Not allowed.' }, 403)
  const text = await readBody(req)
  if (text === null)
    return json(res, { error: 'The message is too long.' }, 413, {
      Connection: 'close',
    })
  let body
  try {
    body = JSON.parse(text)
  } catch {
    return json(res, { error: 'Check the message.' }, 400)
  }
  if (!chatReady()) return json(res, { error: 'AI chat is off.' }, 503)
  const place = reserve?.()
  if (place?.error)
    return json(res, { error: place.error }, 429, {
      'Retry-After': String(place.retry),
    })
  const abort = new AbortController()
  res.on('close', () => abort.abort())
  const send = (event) => {
    if (!res.destroyed) res.write(JSON.stringify(event) + '\n')
  }
  try {
    await answer(body, {
      signal: abort.signal,
      start() {
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          'X-Accel-Buffering': 'no',
        })
        res.flushHeaders()
        return send
      },
    })
    res.end()
  } catch (e) {
    if (abort.signal.aborted) return
    const error = e instanceof z.ZodError ? 'Check the message.' : e.message
    if (!res.headersSent) return json(res, { error }, 400)
    send({ type: 'error', error })
    res.end()
  } finally {
    place?.release()
  }
}

async function file(req, res, path) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' })
    return res.end()
  }
  // Tile sets are sparse. In development a missing tile must be a 404 too,
  // or the map reads the page's HTML as a tile.
  if (
    dev &&
    /^\/palestine-map\/(tiles|buildings|terrain|fonts\/\w+)\/[\w-]+\.(pbf|png)$/.test(
      path,
    )
  ) {
    const tile = await stat(resolve('public' + path)).catch(() => null)
    if (!tile?.isFile()) {
      res.writeHead(404)
      return res.end('Not found')
    }
  }
  if (dev) return dev.middlewares(req, res)
  try {
    const base = resolve('dist')
    const target = resolve(base, path === '/' ? 'index.html' : '.' + path)
    if (!target.startsWith(base + sep)) throw Error()
    const info = await stat(target)
    if (!info.isFile()) throw Error()
    res.writeHead(200, {
      'Content-Length': info.size,
      'Content-Type': types[extname(target)] || 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    })
    if (req.method === 'HEAD') return res.end()
    await pipeline(createReadStream(target), res)
  } catch {
    if (res.headersSent) return res.destroy()
    res.writeHead(404)
    res.end('Not found')
  }
}

async function serve(req, res) {
  let path
  try {
    path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    res.writeHead(400)
    return res.end('Bad request')
  }
  if (path === '/api/chat') return chat(req, res)
  return file(req, res, path)
}

const port = Number(process.env.PORT || 5173)
const host = process.env.HOST || '127.0.0.1'
createServer((req, res) =>
  serve(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }),
).listen(port, host, () =>
  console.log(`Sitewise Palestine at http://${host}:${port}`),
)
