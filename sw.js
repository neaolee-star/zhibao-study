/* 植保研习室 PWA Service Worker — 离线秒开 + 自动检测新版 + 目录图片按需持久缓存 */
const CORE_CACHE = 'zhibao-core-3.4.2-669ac2c3';
const CAT_CACHE = 'zhibao-catalog-2024';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CORE_CACHE).then(cache => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k.startsWith('zhibao-core-') && k !== CORE_CACHE)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 跨域请求（如 GitHub API 同步）直接走网络，绝不缓存
  if (url.origin !== self.location.origin) return;

  // 公司目录扫描图：优先本地持久缓存，未命中再拉取并缓存（更新代码时不重复下载）
  if (url.pathname.includes('/catalog/')) {
    event.respondWith(
      caches.open(CAT_CACHE).then(cache =>
        cache.match(req).then(hit => hit || fetch(req).then(res => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }))
      )
    );
    return;
  }

  // 核心页面与资源：优先缓存秒开（支持完全断网），发现新版由前台提示后平滑切换
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CORE_CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
