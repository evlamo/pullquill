/** Writes the small service worker that lets the app open with the internet off. */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const files = (readdirSync('dist', { recursive: true, withFileTypes: true }))
  .filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.replace(/^dist\//, ''))
  // The picture for shared links is asked for by other sites, never by the app.
  .filter((f) => !/^(?:sw\.js|index\.html|home\/share\.jpg)$|\.(?:mp4|webm)$/.test(f))
  .sort()
const hash = createHash('sha256')
for (const f of ['index.html', ...files]) hash.update(f).update(readFileSync(`dist/${f}`))
const version = hash.digest('hex').slice(0, 12)

writeFileSync('dist/sw.js', `const NAME = 'pullquill-${version}'
const FILES = ${JSON.stringify(['./', ...files])}
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))))
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // Other apps can share this address, so only our own old copies go.
  for (const k of await caches.keys()) if (k.startsWith('pullquill-') && k !== NAME) await caches.delete(k)
  await self.clients.claim()
})()))
// A new version waits here until the app says no file is being made.
self.addEventListener('message', (e) => { if (e.data === 'take over') self.skipWaiting() })
const HOME = new URL('./', location).href
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || /\\.(?:mp4|webm)$/.test(url.pathname)) return
  e.respondWith((async () => {
    const cache = await caches.open(NAME)
    const hit = await cache.match(url.origin + url.pathname === HOME + 'index.html' ? HOME : e.request, { ignoreSearch: true })
    return hit ?? fetch(e.request)
  })())
})
`)

const size = (f: string) => gzipSync(readFileSync(`dist/${f}`)).length
const html = readFileSync('dist/index.html', 'utf8')
const first = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]!)
const total = first.reduce((s, f) => s + size(f), size('index.html'))
console.log(`Service worker ${version}: ${files.length + 1} files. First load ${(total / 1024).toFixed(0)} KB compressed, without fonts.`)
if (total > 350 * 1024) {
  console.error('The first load is over 350 KB.')
  process.exit(1)
}
