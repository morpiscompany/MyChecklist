const cacheName = 'morpis-my-checklist-offline-v13';
const scope = self.registration.scope;
const home = new URL('./', scope).href;
const assets = [
  "./manifest.webmanifest?v=icons-6",
  "./assets/icons/tab-safari.ico?v=2",
  "./assets/icons/tab-safari-192.png?v=2",
  "./assets/icons/checklist-ios-120.png",
  "./assets/icons/checklist-ios-152.png",
  "./assets/icons/checklist-ios-167.png",
  "./assets/icons/checklist-ios-180.png",
  "./assets/icons/checklist-ios-512.png",
  "./src/main.js?v=77",
  "./assets/icons/checklist-ios-192.png",
  "./assets/icons/checklist-solid-192.png",
  "./assets/icons/checklist-solid-512.png"
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([home, ...assets.map(path => new URL(path, scope).href)]
      .map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('morpis-my-checklist-offline-') && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function navigate(request) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (!response.ok) throw new Error('Page unavailable');
    try {
      const html = await response.clone().text();
      const module = html.match(/<script type="module" src="([^"]+)"/)?.[1];
      if (module) {
        const url = new URL(module, response.url || home).href;
        if (url.startsWith(scope)) {
          if (!(await cache.match(url))) {
            const script = await fetch(url, { cache: 'reload' });
            if (!script.ok) throw new Error('Script unavailable');
            await cache.put(url, script);
          }
          await cache.put(home, response.clone());
        }
      }
    } catch {
      // Keep the last bootable offline copy if the new assets cannot be cached.
    }
    return response;
  } catch {
    return await cache.match(home) ?? Response.error();
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(scope)) return;
  const rootPath = new URL(home).pathname;
  if (request.mode === 'navigate' && (url.pathname === rootPath || url.pathname === rootPath + 'index.html')) {
    event.respondWith(navigate(request));
    return;
  }
  if (!['script', 'style', 'image', 'font', 'manifest'].includes(request.destination)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(request) ?? fetch(request);
  })());
});
