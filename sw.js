// Service worker: permite abrir la app sin internet
const CACHE = 'ag-bitacora-v6';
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
    await marcarEntregado().catch(() => { });
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (cs.some(c => c.visibilityState === 'visible')) return;          // la app está abierta: ella avisa sola
    const c = await caches.open(AVISOS);
    if (await c.match(clave)) return;                                    // este cel ya lo avisó
    await c.put(clave, new Response('1'));
    const ks = await c.keys(); if (ks.length > 300) await Promise.all(ks.slice(0, ks.length - 200).map(k => c.delete(k)));
    await self.registration.showNotification(d.title || '🔊 Audio Gallardo', { body: d.body || '', icon: 'icon-192.png', badge: 'badge.png', tag, vibrate: [200, 100, 200] });
  })());
});

// Le avisa al otro que el mensaje ya llegó a este cel (✓✓ grises), aunque la app esté cerrada
async function marcarEntregado() {
  const c = await caches.open(AVISOS);
  const r = await c.match(self.registration.scope + 'cfg'); if (!r) return;
  const cfg = await r.json(); if (!cfg.rt || !cfg.me) return;
  let tok = null; const t = await c.match(self.registration.scope + 'tok');
  if (t) { const j = await t.json(); if (j.exp > Date.now() + 60000) tok = j.tok; }
  if (!tok) {
    const res = await fetch('https://securetoken.googleapis.com/v1/token?key=' + cfg.apiKey, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(cfg.rt) });
    if (!res.ok) return; const j = await res.json(); tok = j.id_token;
    await c.put(self.registration.scope + 'tok', new Response(JSON.stringify({ tok, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 })));
  }
  const url = 'https://firestore.googleapis.com/v1/projects/' + cfg.projectId + '/databases/(default)/documents/negocios/' + cfg.code + '/presencia/' + cfg.me + '?updateMask.fieldPaths=entregado&key=' + cfg.apiKey;
  await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ fields: { entregado: { integerValue: String(Date.now()) } } }) });
}
