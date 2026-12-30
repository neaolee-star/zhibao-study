/* 植保研习室 PWA Service Worker — 离线秒开 + 自动检测新版 + 目录图片与锁屏 MP3 音频持久缓存（支持 iOS 206 Range） */
const CORE_CACHE = 'zhibao-core-3.5.1-d8406780';
const CAT_CACHE = 'zhibao-catalog-2024';
const AUDIO_CACHE = 'zhibao-audio-12f5c39f';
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
          .filter(k =>
            (k.startsWith('zhibao-core-') && k !== CORE_CACHE) ||
            (k.startsWith('zhibao-audio-') && k !== AUDIO_CACHE)
          )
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

// 兼容 iOS Safari <audio> 的 Range: bytes=start-end 分片请求，确保断网锁屏也能正常播放与循环
async function serveAudioWithRange(req, url) {
  const cache = await caches.open(AUDIO_CACHE);
  const cacheKey = new Request(url.origin + url.pathname);
  const hit = await cache.match(cacheKey);
  const rangeHeader = req.headers.get('range');

  if (!hit) {
    // 尚未离线缓存：直接走网络（GitHub Pages 原生支持 206 Range）
    const netRes = await fetch(req);
    if (!rangeHeader && netRes && netRes.status === 200) {
      cache.put(cacheKey, netRes.clone());
    }
    return netRes;
  }

  if (!rangeHeader) return hit;

  const buf = await hit.arrayBuffer();
  const total = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/i.exec(rangeHeader);
  if (!m) return hit;

  let start = m[1] ? parseInt(m[1], 10) : 0;
  let end = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
  if (!m[1] && m[2]) {
    // suffix-byte-range-spec: bytes=-500
    const suffix = parseInt(m[2], 10);
    start = Math.max(0, total - suffix);
    end = total - 1;
  }
  if (isNaN(start) || isNaN(end) || start >= total || start > end) {
    return new Response('', {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }

  const chunk = buf.slice(start, end + 1);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(chunk.byteLength)
    }
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 跨域请求（如 GitHub API 同步）直接走网络，绝不缓存
  if (url.origin !== self.location.origin) return;

  // 锁屏 MP3 随身电台：命中离线缓存则用标准 206 Range 响应，未缓存则直连流式播放
  if (url.pathname.includes('/audio/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(serveAudioWithRange(req, url));
    return;
  }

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
