// offline-worker.js - lets j1939-decoder.html open without internet after one visit.
// It is registered for that page only, so the rest of the site never goes through it.
// Online, files still come from the network first, so an update shows at once.
'use strict';

const PAGE = 'j1939-decoder.html';
// Every file the page needs. verify-dom.mjs fails when one is missing here.
const FILES = [
  PAGE, 'favicon.svg', 'tailwind.css', 'styles.css', 'app.js', 'engine-faults.js', 'j1939-decoder.js', 'dm1-trace.js',
  'can-database.js', 'trace-page.js', 'sample-dm1.trc', 'sample-signals.dbc',
];
const CACHE = 'j1939-tools';
const FONT_CACHE = 'j1939-fonts'; // filled by the page, see j1939-decoder.js
const WAIT_MS = 3000; // a machine's Wi-Fi can be connected and still have no internet

// Saves nothing unless every file arrived, so the saved files always fit together.
async function save() {
  const copies = await Promise.all(FILES.map(async file => {
    const response = await fetch(file, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    // A plain copy: browsers refuse to open a page from a redirected response, and Vercel redirects .html addresses.
    return new Response(await response.blob(), { headers: { 'Content-Type': response.headers.get('Content-Type') || '' } });
  }));
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map((file, i) => cache.put(file, copies[i])));
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(save());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const isPage = request.mode === 'navigate';
  const isFont = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  const file = isPage ? PAGE : FILES.find(name => new URL(name, self.location.href).href === url.origin + url.pathname);
  if (!file && !isFont) return;

  const network = fetch(request);
  const tooSlow = new Promise((resolve, reject) => { setTimeout(() => reject(new Error('slow')), WAIT_MS); });
  event.respondWith(Promise.race([network, tooSlow]).catch(async () => {
    const cache = await caches.open(isFont ? FONT_CACHE : CACHE);
    return (await cache.match(file || request.url, { ignoreVary: true })) || network;
  }));
  if (isPage) event.waitUntil(network.then(save).catch(() => { /* offline: keep the files saved before */ }));
});
