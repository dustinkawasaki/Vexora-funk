const CACHE = "vexora-pwa-v16";
const CORE = [
  "./",
  "./index.html",
  "./dashboard.html",
  "./manifest.webmanifest",
  "./icon.svg",
  "./update.js",
  "./version.json"
];

async function cacheCore() {
  const cache = await caches.open(CACHE);
  for (const asset of CORE) {
    const url = new URL(asset, self.registration.scope);
    const response = await fetch(new Request(url.href, { cache: "reload" }));
    if (!response.ok) throw new Error("Update-Datei konnte nicht geladen werden: " + asset);
    await cache.put(url.href, response.clone());
  }
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    await cacheCore();
    // Neue Version wird ohne manuelle Bestätigung aktiviert.
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith("vexora-pwa-") && key !== CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  const criticalFile =
    url.pathname.endsWith("/version.json") ||
    url.pathname.endsWith("/update.js") ||
    url.pathname.endsWith("/dashboard.html") ||
    url.pathname.endsWith("/index.html");

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (criticalFile || request.mode === "navigate") {
      try {
        const response = await fetch(request, { cache: "no-store" });
        if (response && response.ok) {
          await cache.put(request, response.clone());
          return response;
        }
      } catch (_) {}
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === "navigate") {
        const fallback = await cache.match("./index.html");
        if (fallback) return fallback;
      }
      return new Response("Offline – Datei nicht im Cache vorhanden.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }

    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  })());
});
