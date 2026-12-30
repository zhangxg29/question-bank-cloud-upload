/* 我考·智能刷题系统 Service Worker
   页面本地缓存秒开（后台静默更新），带哈希静态文件强缓存不重复下载。
   题库与进度来自 Supabase（网络），这类接口一律不缓存。/za/ 由自己的 sw.js 独立处理。 */
const CACHE = 'wk-question-v7';
const SHELL = [
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-192-maskable.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf('wk-question-') === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchAndStore(req, key) {
  return fetch(req).then((res) => {
    if (res && res.status === 200) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key || req, copy));
    }
    return res;
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.hostname.includes('supabase')) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (url.pathname.indexOf(scopePath + 'za/') === 0) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      caches.open(CACHE).then((c) => c.match('./index.html')).then((cached) => {
        const net = fetchAndStore(req, './index.html').catch(() => null);
        if (cached) return cached;
        return net.then((res) => res || new Response('Offline', { status: 503 }));
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetchAndStore(req).catch(() => cached);
    })
  );
});
