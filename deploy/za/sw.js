/* 注安一穿四离线缓存 Service Worker：页面本地缓存秒开 + 后台静默更新；带哈希题库文件缓存优先零重下 */
var CACHE_VER = 'za-pwa-cache-2026-12-31-v12';
var CORE_FILES = ['./index.html', './icon-180.png', './icon-192.png', './manifest.webmanifest'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VER).then(function (cache) {
      return Promise.all(CORE_FILES.map(function (u) {
        return cache.add(u).catch(function () { return null; });
      })).then(function () {
        return cache.match('./index.html').then(function (r) { return r ? r.text() : ''; }).then(function (txt) {
          var m = txt.match(/data\.[0-9a-f]{10}\.js/);
          if (m) return cache.add('./' + m[0]).catch(function () { return null; });
        }).catch(function () { return null; });
      });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('za-pwa-cache-') === 0 && k !== CACHE_VER; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function fetchAndCache(req, cacheKey) {
  return fetch(req).then(function (resp) {
    if (resp && resp.ok && resp.type !== 'opaque') {
      var copy = resp.clone();
      caches.open(CACHE_VER).then(function (c) { c.put(cacheKey || req, copy); });
    }
    return resp;
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  var isPage = req.mode === 'navigate' || url.pathname.slice(-5) === '.html' || url.pathname.slice(-1) === '/';
  if (isPage) {
    event.respondWith(
      caches.open(CACHE_VER).then(function (cache) {
        return cache.match('./index.html').then(function (cached) {
          var netPromise = fetchAndCache(req, './index.html').catch(function () { return null; });
          if (cached) return cached;
          return netPromise.then(function (resp) { return resp || cache.match('./index.html'); });
        });
      })
    );
  } else if (/\/data\.[0-9a-f]{10}\.js$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(function (cached) {
        if (cached) return cached;
        return fetchAndCache(req);
      })
    );
  } else {
    event.respondWith(
      caches.match(req).then(function (cached) {
        var net = fetchAndCache(req).catch(function () { return cached; });
        return cached || net;
      })
    );
  }
});
