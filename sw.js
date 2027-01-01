/* Natalia's Planner 4.3 — actualización en red y respaldo sin conexión.
   Solo guarda recursos estáticos, nunca peticiones de Supabase ni datos de usuario. */
const CACHE = 'mylife-static-v4.3-20270101';
const SCOPE = new URL(self.registration.scope);
const SHELL = ['index.html', 'app.js', 'styles.css', 'config.js', 'planner.webmanifest', 'planner-icon-192.png', 'planner-icon-512.png', 'planner-favicon.png', 'planner-apple-touch.png', 'planner-maskable-512.png', 'favicon.ico'];
const STATIC = new Set([...SHELL, 'manifest.webmanifest', 'manifest.json',
  'icon-192.png', 'icon-512.png', 'icon.svg', 'favicon.ico']);
const href = name => new URL(name, SCOPE).href;
const shellPaths = new Set([SCOPE.pathname, new URL('index.html', SCOPE).pathname]);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Fallar una descarga no impide actualizar el worker ni bloquea la aplicación.
    await Promise.allSettled(SHELL.map(async name => {
      const url = href(name);
      const response = await fetch(url, {cache:'reload'});
      if (response.ok) await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Solo se retiran versiones anteriores de este caché estático.
    // No se toca localStorage, IndexedDB, sesiones ni otros cachés.
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('mylife-static-v') && k !== CACHE)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function fresh(request, key, fallback) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request, {cache:'no-store'});
    if (response.ok || response.type === 'opaque') {
      if (!response.redirected) {
        try { await cache.put(key, response.clone()); } catch {}
      }
      return response;
    }
    // Mostrar el error real si existe; recurrir al respaldo solo por fallo temporal.
    if (response.status < 500) return response;
    return (await cache.match(key)) || (fallback && await cache.match(fallback)) || response;
  } catch {
    return (await cache.match(key)) || (fallback && await cache.match(fallback)) || Response.error();
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === SCOPE.origin) {
    if (request.mode === 'navigate' && shellPaths.has(url.pathname)) {
      // La aplicación es una página estática. Evitar guardar URL de autenticación.
      if (url.search) return;
      event.respondWith(fresh(request, href('index.html')));
      return;
    }
    if (!url.pathname.startsWith(SCOPE.pathname)) return;
    const relative = url.pathname.slice(SCOPE.pathname.length);
    if (STATIC.has(relative)) {
      event.respondWith(fresh(request, url.href,href(relative)));
    }
    return;
  }
  // La biblioteca cliente es un script público, no una API ni un registro privado.
  if (request.destination === 'script' &&
      ['cdn.jsdelivr.net','unpkg.com'].includes(url.hostname) &&
      url.pathname.includes('@supabase/supabase-js')) {
    event.respondWith(fresh(request, url.href));
  }
});
