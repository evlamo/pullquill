/**
 * A plain file server for the built app, as a static host would serve it: files under /pullquill/, a 404 for anything else.
 * Usage: node scripts/serve.ts [port]. It is for trying the build and for the browser tests. The app itself needs no server.
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const port = Number(process.argv[2] ?? 4352)
const FOLDER = '/pullquill/'
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8',
}

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
  const file = path === FOLDER ? 'index.html' : normalize(path.slice(FOLDER.length))
  const body = path.startsWith(FOLDER) && !file.startsWith('..') ? await readFile(join('dist', file)).catch(() => null) : null
  if (!body) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return }
  const type = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' }
  // Safari only plays a video from a host that can send a part of it.
  const part = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  if (!part || Number(part[1]) >= body.length) { res.writeHead(200, { ...type, 'content-length': body.length }).end(body); return }
  const from = Number(part[1])
  const to = Math.min(part[2] ? Number(part[2]) : Infinity, body.length - 1)
  res.writeHead(206, { ...type, 'content-length': to - from + 1, 'content-range': `bytes ${from}-${to}/${body.length}` }).end(body.subarray(from, to + 1))
})
server.listen(port, '127.0.0.1', () => console.log(`Pullquill on http://localhost:${port}${FOLDER}`))
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.closeAllConnections(); server.close(() => process.exit(0)) })
