const CACHE = 'count-shell-v22';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './feedback.mjs', './sounds/count-pop.wav', './model.mjs', './config.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './fonts/google-fonts.css', './fonts/lobster-two-regular.ttf', './fonts/lobster-two-bold.ttf', './assets/icecream.png', './assets/coffee.png', './assets/soda.png', './assets/tea.png', './assets/hotcocoa.png', './vendor/firebase-app-compat.js', './vendor/firebase-auth-compat.js', './vendor/firebase-firestore-compat.js'];
ASSETS.push('./updates.mjs', './entry-editor.mjs');
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  // Bypass the HTTP cache as well: a new cache name must contain fresh files.
  await cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
// The page reloads only after pending writes and open editors are finished.
self.addEventListener('activate', event => event.waitUntil((async () => {
  const oldCaches = (await caches.keys()).filter(key => key.startsWith('count-shell-') && key !== CACHE);
  // Keep the immediately previous shell for requests already handled by its worker.
  await Promise.all(oldCaches.slice(0, -1).map(key => caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (event.request.mode === 'navigate') return (await cache.match('./index.html')) || fetch(event.request);
    return (await cache.match(event.request)) || fetch(event.request);
  })());
});
