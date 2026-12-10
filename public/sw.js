const CACHE = "acornvale-v50";
const SHELL = ["/", "/css/app.css", "/css/ui-polish.css", "/css/furniture-fx.css", "/css/title-screen.css", "/js/ui-polish.js", "/js/skill-ready.js", "/js/skill-icons.js", "/js/app.js", "/js/dev-list.js", "/js/furniture-fx.js", "/js/title-screen.js", "/js/furniture.js", "/js/render.js", "/js/look.js", "/js/hero-doll.js", "/js/hero-frames.js", "/js/hero-anim.js", "/js/world-bg.js", "/js/physics.js", "/manifest.webmanifest", "/favicon.svg", "/img/title-bg.jpg", "/img/title-bg-wide.jpg", "/heroes/warrior/manifest.json", "/heroes/mage/manifest.json", "/heroes/archer/manifest.json", "/heroes/thief/manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && url.pathname !== "/health") {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match("/"))),
  );
});
