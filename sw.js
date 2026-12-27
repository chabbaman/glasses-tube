// Opens from a saved copy straight away, and refreshes that copy for next time.
const PREFIX = 'glasses-tube-', CACHE = PREFIX + 'v13';
const at = p => new URL(p, self.registration.scope).href;
const SHELL = ['./', 'app.js', 'link.js', 'record.js', 'mic.js', 'far.js', 'share.js', 'gallery.js', 'search.js', 'search.bin', 'peerjs.min.js'].map(at);
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = e.request.url.split('#')[0].split('?')[0];
  if (e.request.method !== 'GET' || !SHELL.includes(url)) return;
  const fresh = fetch(url, { cache: 'no-cache' }).then(async r => { if (r.ok) await (await caches.open(CACHE)).put(url, r.clone()); return r; });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(url).then(hit => hit || fresh));
});
