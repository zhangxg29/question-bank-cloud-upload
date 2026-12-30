/* 注安一穿四离线缓存 Service Worker：网络优先（弱网/断网回退缓存），不拦截 Supabase 等跨域请求 */
var CACHE_VER = 'za-pwa-cache-2026-12-30-v11';
var CORE_FILES = ['./index.html', './icon-180.png', './icon-192.png', './manifest.webmanifest'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VER).then(function (cache) {
      return Promise.all(CORE_FILES.map(function (u) {
        return cache.add(u).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      // 只清理本应用 za-pwa-cache- 前缀的旧缓存，绝不触碰同域名下“我考”主站的 wk-question-* 缓存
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
  // 只处理本站静态资源，云端同步与外部接口一律直连网络
  if (url.origin !== self.location.origin) return;

  var isPage = req.mode === 'navigate' || url.pathname.slice(-5) === '.html' || url.pathname.slice(-1) === '/';
  if (isPage) {
    // 页面：优先联网拿最新题库与代码（3.5秒内无响应则先用缓存秒开，网络稍后仍会更新缓存）
    event.respondWith(
      new Promise(function (resolve, reject) {
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          caches.match('./index.html').then(function (hit) {
            if (hit) resolve(hit);
            else reject(new Error('offline-timeout'));
          });
        }, 3500);
        fetchAndCache(req, './index.html').then(function (resp) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(resp);
        }).catch(function (err) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        });
      }).catch(function () {
        return caches.match('./index.html').then(function (r) { return r || caches.match('./'); });
      })
    );
  } else {
    // 图标/manifest等静态小文件：缓存优先，后台顺带更新
    event.respondWith(
      caches.match(req).then(function (cached) {
        var net = fetchAndCache(req).catch(function () { return cached; });
        return cached || net;
      })
    );
  }
});
