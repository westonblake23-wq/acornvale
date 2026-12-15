// Hashed URLs stay in this cache across later deploys. Do not rename the cache
// when a single file changes: the new hash is a new URL, and the old URL is dropped
// here without downloading the files that did not change.
const CACHE = "acornvale-v74";

function freshDocument(url, request) {
  return request.mode === "navigate"
    || url.pathname === "/"
    || url.pathname === "/index.html"
    || url.pathname === "/sw.js"
    || url.pathname === "/asset-rev.json";
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
    try {
      const rev = await fetch("/asset-rev.json", { cache: "no-store" }).then((res) => res.json());
      const keep = new Set(Object.entries(rev).map(([file, hash]) => `${file}?v=${hash}`));
      const cache = await caches.open(CACHE);
      const keys = await cache.keys();
      await Promise.all(keys.map((req) => {
        const url = new URL(req.url);
        const id = url.pathname + url.search;
        if (url.searchParams.has("v") && !keep.has(id)) return cache.delete(req);
        return Promise.resolve();
      }));
    } catch {
      // Offline activate keeps the hashed responses already stored.
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (freshDocument(url, request)) {
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }
  if (url.searchParams.has("v")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })());
    return;
  }
  event.respondWith(
    fetch(request).catch(() => caches.match(request).then((hit) => hit || caches.match("/"))),
  );
});
