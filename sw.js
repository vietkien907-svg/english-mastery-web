const CACHE_NAME = 'english-mastery-v122.0';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './data.js',
  './unit_collocations_idioms_data.js',
  './listening_data.js',
  './vietnam_today_data.js',
  './educational_channels_data.js',
  './international_news_videos.js',
  './bilingual_news_data.js',
  './reading_lexicon.js',
  './reading_hp3_data.js',
  './reading-hp3-engine.js',
  './conversation_data.js',
  './ocr-vocab-engine.js',
  './unit-review-engine.js',
  './focus-session-engine.js',
  './security-guard-engine.js',
  './auth-gate-engine.js',
  './streak-deadline-engine.js',
  './translation_bank_units.js',
  './translation_bank_media.js',
  './translation_bank_ielts.js',
  './translation_bank_trends.js',
  './translation-practice-engine.js',
  './read-aloud-engine.js',
  './vi-en-games-engine.js',
  './picture-vocab-engine.js',
  './app.js',
  './speaking-forecast.js',
  './speaking-knowledge-bank.js',
  './speakout-speaking-data.js',
  './speaking-engine.js',
  './speaking.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Network-First with Cache Fallback for dynamic updates
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Never cache dynamic backend API endpoints
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Skip external APIs or chrome extensions from strict caching
  if (url.origin !== location.origin) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    );
    return;
  }

  // Handle local app files (always bypass HTTP disk cache on navigation/core JS so updates take effect immediately)
  const fetchOptions = (event.request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))
    ? { cache: 'no-store' }
    : undefined;
  event.respondWith(
    fetch(event.request, fetchOptions)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
      })
  );
});
