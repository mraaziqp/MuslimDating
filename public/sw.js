/*
 * NikahPath service worker.
 *
 * Privacy first: nothing under /api/ is ever cached (profiles, photos, messages stay
 * on the server). Only the app's own static files are cached, so repeat visits load
 * fast; when the network is gone, pages show an offline notice instead of an error.
 */
const VERSION = "v1";
const SHELL = `nikahpath-shell-${VERSION}`;
const ASSETS = `nikahpath-assets-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const MAX_ASSETS = 80;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll([OFFLINE_URL, "/icons/icon-192.png", "/manifest.webmanifest"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cacheName) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(key);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache personal data.
  if (url.pathname.startsWith("/api/")) return;

  // Pages: always try the network (so a new release is picked up straight away).
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Fingerprinted build files and icons never change under the same name: cache first.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              event.waitUntil(
                caches
                  .open(ASSETS)
                  .then((cache) => cache.put(request, copy))
                  .then(() => trim(ASSETS)),
              );
            }
            return response;
          }),
      ),
    );
  }
});
