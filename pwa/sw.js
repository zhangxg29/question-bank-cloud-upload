/* 我考·智能刷题系统 Service Worker
   作用：让安卓/iOS 满足可安装 PWA 条件，并支持离线打开应用外壳。
   题库与进度来自 Supabase（网络），这类接口一律不缓存，保证数据实时。
   注：/za/ 注安子应用由它自己的 za/sw.js（作用域 /za/）独立缓存，这里完全放行。 */
const CACHE = 'wk-question-v6';
const SHELL = [
  './',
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
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // 只清理 wk-question- 前缀的旧缓存，绝不触碰 /za/ 子应用的 za-pwa-cache-* 缓存
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf('wk-question-') === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 云端数据接口与其他来源：始终走网络，不缓存
  if (url.origin !== self.location.origin || url.hostname.includes('supabase')) return;
  // /za/ 注安子应用目录完全交由 za/sw.js 处理（即使它尚未注册也不混入主站外壳缓存）
  const scopePath = new URL(self.registration.scope).pathname;
  if (url.pathname.indexOf(scopePath + 'za/') === 0) return;

  // 页面导航：网络优先，离线时回退缓存外壳；仅首页写入 './index.html'，防止子页面覆盖首页缓存
  if (req.mode === 'navigate') {
    const isHomeNav = url.pathname === scopePath || url.pathname === scopePath + 'index.html' || url.pathname === '/' || url.pathname.endsWith('/index.html');
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(isHomeNav ? './index.html' : req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')).then((r) => r || caches.match('./')))
    );
    return;
  }

  // 静态资源：缓存优先
  e.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
