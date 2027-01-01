const NAME = 'pullquill-f6b6a5160936'
const FILES = ["./","app.webmanifest","assets/backup-DQRNczcx.js","assets/book-BoXTe7fI.js","assets/encode-zvgqYMN2.js","assets/engine-GpLDL3qC.js","assets/how-BiRb-02a.js","assets/index-BpOdXrc6.css","assets/index-sQcVtKt2.js","assets/jobbar-DAWDdPBc.js","assets/make-BiAytrPU.js","assets/newtext-bo8nzlfr.js","assets/phone-Cmb6ibmb.js","assets/settings-DBe3-GQ1.js","assets/shelf-t4xJjqHL.js","assets/worker-BqALTAiN.js","fonts/big-shoulders/OFL.txt","fonts/big-shoulders/big-shoulders-latin-ext-wght-normal.woff2","fonts/big-shoulders/big-shoulders-latin-wght-normal.woff2","fonts/bricolage-grotesque/OFL.txt","fonts/bricolage-grotesque/bricolage-grotesque-latin-ext-standard-normal.woff2","fonts/bricolage-grotesque/bricolage-grotesque-latin-standard-normal.woff2","fonts/caprasimo/OFL.txt","fonts/caprasimo/caprasimo-latin-400-normal.woff2","fonts/caprasimo/caprasimo-latin-ext-400-normal.woff2","fonts/grenze-gotisch/OFL.txt","fonts/grenze-gotisch/grenze-gotisch-latin-ext-wght-normal.woff2","fonts/grenze-gotisch/grenze-gotisch-latin-wght-normal.woff2","fonts/grenze/OFL.txt","fonts/grenze/grenze-latin-500-italic.woff2","fonts/grenze/grenze-latin-500-normal.woff2","fonts/grenze/grenze-latin-600-normal.woff2","fonts/grenze/grenze-latin-ext-500-italic.woff2","fonts/grenze/grenze-latin-ext-500-normal.woff2","fonts/grenze/grenze-latin-ext-600-normal.woff2","fonts/im-fell-double-pica/OFL.txt","fonts/im-fell-double-pica/im-fell-double-pica-latin-400-italic.woff2","fonts/im-fell-double-pica/im-fell-double-pica-latin-400-normal.woff2","fonts/literata/OFL.txt","fonts/literata/literata-latin-ext-standard-italic.woff2","fonts/literata/literata-latin-ext-standard-normal.woff2","fonts/literata/literata-latin-standard-italic.woff2","fonts/literata/literata-latin-standard-normal.woff2","fonts/martian-mono/OFL.txt","fonts/martian-mono/martian-mono-latin-ext-standard-normal.woff2","fonts/martian-mono/martian-mono-latin-standard-normal.woff2","fonts/young-serif/OFL.txt","fonts/young-serif/young-serif-latin-400-normal.woff2","fonts/young-serif/young-serif-latin-ext-400-normal.woff2","home/film.jpg","home/look-burn.jpg","home/look-cold.jpg","home/look-marked.jpg","home/look-meet.jpg","home/look-porch.jpg","home/look-signal.jpg","home/look-thorn.jpg","home/series-heights.jpg","home/series-jane.jpg","home/series-shelf.jpg","home/set-1.jpg","home/set-10.jpg","home/set-11.jpg","home/set-12.jpg","home/set-2.jpg","home/set-3.jpg","home/set-4.jpg","home/set-5.jpg","home/set-6.jpg","home/set-7.jpg","home/set-8.jpg","home/set-9.jpg","icon-180.png","icon-512.png","icon.svg","licenses.txt"]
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
  if (e.request.method !== 'GET' || url.origin !== location.origin || /\.(?:mp4|webm)$/.test(url.pathname)) return
  e.respondWith((async () => {
    const cache = await caches.open(NAME)
    const hit = await cache.match(url.origin + url.pathname === HOME + 'index.html' ? HOME : e.request, { ignoreSearch: true })
    return hit ?? fetch(e.request)
  })())
})
