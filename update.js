(() => {
  const APP_VERSION = document.querySelector('meta[name="vexora-version"]')?.content || "0.0.0";
  const VERSION_URL = "./version.json";
  let registration = null;
  let reloading = false;

  const compareVersions = (a, b) => {
    const aa = String(a).split(".").map(Number);
    const bb = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
      const diff = (aa[i] || 0) - (bb[i] || 0);
      if (diff) return diff;
    }
    return 0;
  };

  function showUpdate(versionInfo) {
    if (document.getElementById("vexora-update-banner")) return;
    const banner = document.createElement("section");
    banner.id = "vexora-update-banner";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.style.cssText = "position:sticky;top:0;z-index:9999;padding:14px 16px;background:#203a62;color:#fff;border-bottom:1px solid #6d9cff;font:14px/1.45 system-ui,sans-serif";
    const top = document.createElement("div");
    top.style.cssText = "display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap";
    const info = document.createElement("div");
    const heading = document.createElement("strong");
    heading.textContent = "VEXORA-Update verfügbar";
    const detail = document.createElement("div");
    detail.textContent = "Version " + versionInfo.version + " ist verfügbar. " + (versionInfo.releaseNotes || "Aktualisiere das Dashboard, um die neueste Version zu verwenden.");
    info.append(heading, detail);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Jetzt aktualisieren";
    button.style.cssText = "border:0;border-radius:9px;padding:10px 14px;background:#9bbcff;color:#081426;font-weight:800;cursor:pointer";
    const progressWrap = document.createElement("div");
    progressWrap.style.cssText = "display:none;margin-top:12px";
    const progressLabel = document.createElement("div");
    progressLabel.textContent = "Update wird heruntergeladen … 0 %";
    progressLabel.style.cssText = "margin-bottom:7px;font-weight:700";
    const track = document.createElement("div");
    track.style.cssText = "height:12px;background:rgba(255,255,255,.2);border-radius:99px;overflow:hidden";
    const bar = document.createElement("div");
    bar.style.cssText = "height:100%;width:0%;background:#8fc5ff;border-radius:99px;transition:width .25s ease";
    track.append(bar);
    const status = document.createElement("small");
    status.textContent = "Das Dashboard bleibt währenddessen geöffnet.";
    status.style.cssText = "display:block;margin-top:6px;color:#d9e8ff";
    progressWrap.append(progressLabel, track, status);
    function progress(value, message) {
      const percent = Math.max(0, Math.min(100, Math.round(value)));
      bar.style.width = percent + "%";
      progressLabel.textContent = (message || "Update wird heruntergeladen …") + " " + percent + " %";
    }
    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "Update läuft …";
      progressWrap.style.display = "block";
      progress(0, "Update wird heruntergeladen …");
      try {
        if ("serviceWorker" in navigator) {
          registration = registration || await navigator.serviceWorker.getRegistration();
          if (registration) {
            progress(12, "Suche nach neuen Dashboard-Dateien …");
            await registration.update();
            let worker = registration.waiting || registration.installing;
            if (worker && worker.state !== "installed" && worker.state !== "activated") {
              await new Promise((resolve, reject) => {
                const timeout = window.setTimeout(() => reject(new Error("Update dauert zu lange")), 30000);
                const onState = () => {
                  if (worker.state === "installed" || worker.state === "activated") {
                    window.clearTimeout(timeout);
                    worker.removeEventListener("statechange", onState);
                    resolve();
                  } else if (worker.state === "redundant") {
                    window.clearTimeout(timeout);
                    worker.removeEventListener("statechange", onState);
                    reject(new Error("Update konnte nicht installiert werden"));
                  }
                };
                worker.addEventListener("statechange", onState);
                onState();
              });
            }
            progress(82, "Neue Dashboard-Dateien wurden zwischengespeichert …");
            worker = registration.waiting || worker;
            if (worker && worker.state !== "activated") {
              const changed = new Promise(resolve => {
                const timeout = window.setTimeout(resolve, 15000);
                navigator.serviceWorker.addEventListener("controllerchange", () => {
                  window.clearTimeout(timeout);
                  resolve();
                }, { once: true });
              });
              worker.postMessage({ type: "SKIP_WAITING" });
              await changed;
            }
          }
        }
        progress(100, "Update erfolgreich heruntergeladen …");
        status.textContent = "Update abgeschlossen. Dashboard wird neu gestartet …";
        reloading = true;
        const url = new URL(location.href);
        url.searchParams.set("vexora_refresh", String(Date.now()));
        window.setTimeout(() => location.replace(url.toString()), 350);
      } catch (error) {
        button.disabled = false;
        button.textContent = "Erneut versuchen";
        status.textContent = "Update fehlgeschlagen. Bitte Internetverbindung prüfen und erneut versuchen.";
        progressLabel.textContent = "Update fehlgeschlagen";
        bar.style.background = "#ffb0a8";
      }
    });
    top.append(info, button);
    banner.append(top, progressWrap);
    document.body.prepend(banner);
  }

  async function checkVersion() {
    try {
      const response = await fetch(VERSION_URL + "?check=" + Date.now(), { cache: "no-store" });
      if (!response.ok) return;
      const info = await response.json();
      if (info.version && compareVersions(info.version, APP_VERSION) > 0) showUpdate(info);
    } catch (_) {
      // Offline: keep the dashboard usable and try again next time.
    }
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", async () => {
      try {
        registration = await navigator.serviceWorker.register("./service-worker.js");
        await checkVersion();
        if (registration.waiting) {
          const response = await fetch(VERSION_URL + "?check=" + Date.now(), { cache: "no-store" });
          if (response.ok) showUpdate(await response.json());
        }
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", async () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              try {
                const response = await fetch(VERSION_URL + "?check=" + Date.now(), { cache: "no-store" });
                if (response.ok) showUpdate(await response.json());
              } catch (_) {}
            }
          });
        });
        window.setInterval(() => {
          registration.update().catch(() => {});
          checkVersion();
        }, 30 * 60 * 1000);
      } catch (_) {}
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) return;
      // Do not reload before the user chooses to apply the update.
    });
  } else {
    window.addEventListener("load", checkVersion);
  }
})();
