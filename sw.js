// Service worker: permite abrir la app sin internet
const CACHE = 'ag-bitacora-v5';
const AVISOS = 'ag-avisos';
const APP = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'badge.png', 'logo-ag.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== AVISOS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Librería de Firebase: primero caché (para funcionar sin señal)
  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return; // Firestore y demás: directo
  // App: primero red (para recibir actualizaciones), si no hay, caché
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});

// Al tocar un aviso, abrir (o enfocar) la app
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});

// Avisos push (los manda el robot aunque la app esté cerrada)
self.addEventListener('push', e => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = Object.assign({}, j.notification || {}, j.data || {}); if (!d.body && j.body) d = j; }
  catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  const tag = d.tag || ('ag-' + Date.now());
  const clave = self.registration.scope + 'av/' + encodeURIComponent(tag);
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (cs.some(c => c.visibilityState === 'visible')) return;          // la app está abierta: ella avisa sola
    const c = await caches.open(AVISOS);
    if (await c.match(clave)) return;                                    // este cel ya lo avisó
    await c.put(clave, new Response('1'));
    const ks = await c.keys(); if (ks.length > 300) await Promise.all(ks.slice(0, ks.length - 200).map(k => c.delete(k)));
    await self.registration.showNotification(d.title || '🔊 Audio Gallardo', { body: d.body || '', icon: 'icon-192.png', badge: 'badge.png', tag, vibrate: [200, 100, 200] });
  })());
});
