/* 離線快取：只處理同網域的 GET 請求，Gemini 等外部請求一律直接走網路。
   所有同網域檔案都「先走網路」：有網路就拿最新版並更新快取，離線時才用快取，所以推送後重開 App 就是新版。
   會改變行為的修改仍要提高 CACHE 版本號，讓已安裝的 App 偵測到新的 sw.js 並自動重新載入。 */
const CACHE = 'ielts-climb-v4';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'units/index.json', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  // 逐檔快取：單一檔案失敗不會讓整個安裝失敗；cache: 'reload' 跳過瀏覽器的 HTTP 快取，確保存到的是最新檔案
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => fetch(new Request(f, { cache: 'reload' })).then(r => r.ok && c.put(f, r)).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // 只清自己的舊版快取，不動同網域其他 App 的快取
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('ielts-climb-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // 頁面導覽（mode 'navigate'）的請求不能帶參數重建，改用網址
  e.respondWith(fetch(e.request.mode === 'navigate' ? u.href : e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
