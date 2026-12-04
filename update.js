(() => {
  const APP_VERSION = document.querySelector('meta[name="vexora-version"]')?.content || "0.0.0";
  const VERSION_URL = "./version.json";
  const RELOAD_KEY = "vexora-auto-reload-version";
  let registration = null;
  let checking = false;
  let reloading = false;

  function compareVersions(a, b) {
    const aa = String(a).split(".").map(Number);
    const bb = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
      const diff = (aa[i] || 0) - (bb[i] || 0);
      if (diff) return diff;
    }
    return 0;
  }

  function reloadOnce(version) {
    if (reloading) return;
    try {
      if (sessionStorage.getItem(RELOAD_KEY) === String(version)) return;
      sessionStorage.setItem(RELOAD_KEY, String(version));
    } catch (_) {}
    reloading = true;
    const target = new URL(location.href);
    target.searchParams.set("vexora_auto_update", String(Date.now()));
    location.replace(target.toString());
  }

  async function checkVersion() {
    if (checking || reloading) return;
    checking = true;
    try {
      const response = await fetch(VERSION_URL + "?check=" + Date.now(), { cache: "no-store" });
      if (!response.ok) return;
      const info = await response.json();
      const latest = String(info.version || "");
      if (!/^\d+\.\d+\.\d+$/.test(latest)) return;
      if (compareVersions(latest, APP_VERSION) > 0) {
        if (registration) await registration.update().catch(() => null);
        reloadOnce(latest);
      } else {
        try { sessionStorage.removeItem(RELOAD_KEY); } catch (_) {}
      }
    } catch (_) {
      // Bei fehlender Verbindung bleibt das Dashboard normal nutzbar.
    } finally {
      checking = false;
    }
  }

  async function start() {
    if (!("serviceWorker" in navigator)) {
      await checkVersion();
      window.setInterval(checkVersion, 5 * 60 * 1000);
      return;
    }
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!reloading) {
        reloading = true;
        const target = new URL(location.href);
        target.searchParams.set("vexora_sw_update", String(Date.now()));
        location.replace(target.toString());
      }
    });
    try {
      registration = await navigator.serviceWorker.register("./service-worker.js", {
        updateViaCache: "none"
      });
      await registration.update();
    } catch (_) {}
    await checkVersion();
    window.setInterval(async () => {
      try { await registration?.update(); } catch (_) {}
      await checkVersion();
    }, 5 * 60 * 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
