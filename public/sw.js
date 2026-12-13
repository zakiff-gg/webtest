const CACHE_NAME = 'absen-ssp-v1';
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
];

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(STATIC_ASSETS);

  // Temukan file JS/CSS hasil build Vite dari index.html agar langsung ter-cache sejak awal
  try {
    const res = await fetch('./index.html', { cache: 'no-cache' });
    if (res.ok) {
      const html = await res.text();
      await cache.put('./index.html', new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }));
      const matches = html.match(/(?:\.\/|\/)?assets\/[A-Za-z0-9_.\-/]+/g) || [];
      const uniqueUrls = [...new Set(matches.map((m) => (m.startsWith('./') ? m : `./${m.replace(/^\//, '')}`)))];
      if (uniqueUrls.length > 0) {
        await cache.addAll(uniqueUrls);
      }
    }
  } catch {
    // Abaikan jika gagal mengambil daftar aset dinamis saat mode dev
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    precacheAppShell().then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigasi halaman: tampilkan cache secepatnya, perbarui di latar belakang
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match('./index.html') || await cache.match('./');
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put('./index.html', res.clone());
            }
            return res;
          })
          .catch(() => null);

        return cached || (await networkPromise) || Response.error();
      })
    );
    return;
  }

  // Aset statis same-origin: cache-first dengan pembaruan jaringan jika belum ada
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;

      try {
        const res = await fetch(req);
        if (res && res.ok) {
          cache.put(req, res.clone());
        }
        return res;
      } catch {
        return Response.error();
      }
    })
  );
});
