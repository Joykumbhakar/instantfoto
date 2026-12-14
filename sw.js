const CACHE_NAME = 'govphoto-v4';
const ASSETS = [
    './',
    './index.html',
    './photo_tool.html',
    './anyfile-studio.html',
    './manifest.json',
    './icon.svg',
    './pwa-192x192.png',
    './pwa-512x512.png',
    './apple-touch-icon.png',
    './anyfile-studio.css',
    './anyfile-studio.js',
    './studio-extras.css',
    './studio-extras.js',
    './custom-canvas.css',
    './custom-canvas.js',
    './lib/anyfile-core.js',
    './lib/studio-extras-core.js',
    './lib/custom-canvas-core.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS).catch(() => {}))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) =>
            Promise.all(
                cacheNames.map((cache) => {
                    if (cache !== CACHE_NAME) {
                        return caches.delete(cache);
                    }
                })
            )
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    if (event.request.url.includes('/api/')) return;

    event.respondWith(
        fetch(event.request)
            .then((response) => {
                if (response && response.status === 200 && response.type === 'basic') {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
                }
                return response;
            })
            .catch(() => caches.match(event.request))
    );
});
