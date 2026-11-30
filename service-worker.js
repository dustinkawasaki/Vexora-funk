const CACHE = "vexora-pwa-v14";
const CORE = [
  "./",
  "./index.html",
  "./dashboard.html",
  "./manifest.webmanifest",
  "./icon.svg",
  "./update.js",
  "./version.json"
];

async function cacheCore(onProgress = () => {}) {
  const cache = await caches.open(CACHE);
  let completed = 0;
  for (const asset of CORE) {
    const url = new URL(asset, self.registration.scope);
    const request = new Request(url.href, { cache: "reload" });
    const response = await fetch(request);
    if (!response.ok) throw new Error("Download fehlgeschlagen: " + asset);
    await cache.put(url.href, response.clone());
    completed++;
    onProgress({
      completed,
      total: CORE.length,
      percent: Math.max(1, Math.round(completed / CORE.length * 100)),
      asset
    });
    await new Promise(resolve => setTimeout(resolve, 130));
  }
}

self.addEventListener("install", event => {
  event.waitUntil(cacheCore());
  // Die neue Version bleibt waiting, bis der Nutzer das Update startet.
});

self.addEventListener("message", event => {
  if (!event.data) return;
  if (event.data.type === "PREPARE_UPDATE") {
    const source = event.source;
    event.waitUntil((async () => {
      try {
        await cacheCore(progress => source?.postMessage({
          type: "UPDATE_PROGRESS",
          ...progress
        }));
        source?.postMessage({ type: "UPDATE_READY" });
      } catch (error) {
        source?.postMessage({
          type: "UPDATE_FAILED",
          message: String(error?.message || error)
        });
      }
    })());
  }
  if (event.data.type === "SKIP_WAITING") self.skipWaiting();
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

    // Critical update files are always checked on the server first.
    // The cache is only an offline fallback.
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
    try {
      const response = await fetch(request);
      if (response && response.ok) await cache.put(request, response.clone());
      return response;
    } catch (error) {
      throw error;
    }
  })());
});
