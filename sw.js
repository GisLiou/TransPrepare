/* 離線快取：只處理同網域的 GET 請求，Gemini 等外部請求一律直接走網路。
   任何會改變行為的修改都要提高 CACHE 版本號。 */
const CACHE = 'ielts-climb-v2';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'units/index.json', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  // 逐檔快取：單一檔案失敗不會讓整個安裝失敗
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(f).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // 只清自己的舊版快取，不動同網域其他 App 的快取
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('ielts-climb-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // 課程資料（units/）每天會新增：先走網路拿最新的，順便存進快取；離線時才用快取
  if (u.pathname.includes('/units/')) {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
