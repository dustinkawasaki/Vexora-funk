(() => {
  const APP_VERSION = document.querySelector('meta[name="vexora-version"]')?.content || "0.0.0";
  const VERSION_URL = "./version.json";
  let registration = null;
  let checking = false;

  function compareVersions(a, b) {
    const aa = String(a).split(".").map(Number);
    const bb = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
      const diff = (aa[i] || 0) - (bb[i] || 0);
      if (diff) return diff;
    }
    return 0;
  }

  function removeUpdate() {
    document.getElementById("vexora-update-banner")?.remove();
  }

  function dismissedVersion() {
    try {
      const dismissed = localStorage.getItem("vexora-dismissed-update") || "";
      const installed = localStorage.getItem("vexora-installed-version") || "";
      return compareVersions(installed, dismissed) > 0 ? installed : dismissed;
    } catch (_) { return ""; }
  }

  function markInstalled(version) {
    try { localStorage.setItem("vexora-installed-version", String(version)); } catch (_) {}
  }

  function dismissVersion(version) {
    try { localStorage.setItem("vexora-dismissed-update", String(version)); }
    catch (_) {}
  }

  function showUpdate(info) {
    if (document.getElementById("vexora-update-banner")) return;
    const banner = document.createElement("section");
    banner.id = "vexora-update-banner";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.style.cssText = "position:sticky;top:0;z-index:9999;padding:14px 16px;background:#203a62;color:#fff;border-bottom:1px solid #6d9cff;font:14px/1.45 system-ui,sans-serif";
    const top = document.createElement("div");
    top.style.cssText = "display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap";
    const infoBox = document.createElement("div");
    const heading = document.createElement("strong");
    heading.textContent = "VEXORA-Update verfügbar";
    const detail = document.createElement("div");
    detail.textContent = "Version " + info.version + " ist verfügbar. " + (info.releaseNotes || "Neue Verbesserungen für dein Dashboard.");
    infoBox.append(heading, detail);

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Jetzt aktualisieren";
    button.style.cssText = "border:0;border-radius:9px;padding:10px 14px;background:#9bbcff;color:#081426;font-weight:800;cursor:pointer";

    const progressWrap = document.createElement("div");
    progressWrap.style.cssText = "display:none;margin-top:12px";
    const progressLabel = document.createElement("div");
    progressLabel.textContent = "Update wird heruntergeladen … 1 %";
    progressLabel.style.cssText = "margin-bottom:7px;font-weight:700";
    const track = document.createElement("div");
    track.style.cssText = "height:12px;background:rgba(255,255,255,.2);border-radius:99px;overflow:hidden";
    const bar = document.createElement("div");
    bar.style.cssText = "height:100%;width:1%;background:#8fc5ff;border-radius:99px;transition:width .32s ease";
    track.append(bar);
    const status = document.createElement("small");
    status.textContent = "Das Dashboard bleibt während des Downloads geöffnet.";
    status.style.cssText = "display:block;margin-top:6px;color:#d9e8ff";
    progressWrap.append(progressLabel, track, status);

    function setProgress(percent, label) {
      const value = Math.max(1, Math.min(100, Math.round(percent)));
      bar.style.width = value + "%";
      progressLabel.textContent = label + " " + value + " %";
    }

    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "Update läuft …";
      progressWrap.style.display = "block";
      setProgress(1, "Update wird heruntergeladen …");

      try {
        if (!("serviceWorker" in navigator)) {
          throw new Error("Dein Browser unterstützt die Update-Funktion nicht.");
        }
        registration = registration || await navigator.serviceWorker.getRegistration();
        if (!registration) throw new Error("Dashboard-Update konnte nicht gestartet werden.");

        let installing = registration.installing;
        const updateFound = new Promise(resolve => {
          registration.addEventListener("updatefound", () => resolve(registration.installing), { once: true });
        });
        await registration.update();
        let worker = registration.waiting || installing || registration.installing;
        if (!worker && !registration.waiting) {
          worker = await Promise.race([
            updateFound,
            new Promise(resolve => setTimeout(() => resolve(null), 8000))
          ]);
        }
        if (worker && worker.state !== "installed" && worker.state !== "activated") {
          status.textContent = "Neue Dashboard-Version wird vorbereitet …";
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error("Download dauerte zu lange.")), 60000);
            const onState = () => {
              if (worker.state === "installed" || worker.state === "activated") {
                clearTimeout(timeout);
                worker.removeEventListener("statechange", onState);
                resolve();
              } else if (worker.state === "redundant") {
                clearTimeout(timeout);
                worker.removeEventListener("statechange", onState);
                reject(new Error("Neue Dateien konnten nicht installiert werden."));
              }
            };
            worker.addEventListener("statechange", onState);
            onState();
          });
        }

        worker = registration.waiting || (worker && worker.state === "installed" ? worker : null);
        if (!worker) {
          const latest = await fetch(VERSION_URL + "?check=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);
          if (latest?.version) dismissVersion(latest.version);
          removeUpdate();
          return;
        }

        const prepared = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            navigator.serviceWorker.removeEventListener("message", onMessage);
            reject(new Error("Download wurde nicht rechtzeitig bestätigt."));
          }, 60000);
          function onMessage(event) {
            const data = event.data || {};
            if (data.type === "UPDATE_PROGRESS") {
              setProgress(data.percent, "Update wird heruntergeladen …");
              status.textContent = "Datei " + data.completed + " von " + data.total + " gespeichert: " + data.asset;
            } else if (data.type === "UPDATE_READY") {
              clearTimeout(timeout);
              navigator.serviceWorker.removeEventListener("message", onMessage);
              resolve();
            } else if (data.type === "UPDATE_FAILED") {
              clearTimeout(timeout);
              navigator.serviceWorker.removeEventListener("message", onMessage);
              reject(new Error(data.message || "Download fehlgeschlagen."));
            }
          }
          navigator.serviceWorker.addEventListener("message", onMessage);
        });

        worker.postMessage({ type: "PREPARE_UPDATE" });
        await prepared;
        setProgress(100, "Update vollständig heruntergeladen …");
        status.textContent = "Alle neuen Dashboard-Dateien sind gespeichert. Update wird aktiviert …";

        const controllerChanged = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error("Aktivierung hat zu lange gedauert.")), 20000);
          navigator.serviceWorker.addEventListener("controllerchange", () => {
            clearTimeout(timeout);
            resolve();
          }, { once: true });
        });
        worker.postMessage({ type: "SKIP_WAITING" });
        await controllerChanged;

        markInstalled(info.version);
        removeUpdate();
        status.textContent = "Update abgeschlossen. Dashboard wird neu gestartet …";
        const target = new URL(location.href);
        target.searchParams.set("vexora_refresh", String(Date.now()));
        location.replace(target.toString());
      } catch (error) {
        button.disabled = false;
        button.textContent = "Erneut versuchen";
        status.textContent = String(error?.message || "Update fehlgeschlagen.") + " Bitte erneut versuchen.";
        progressLabel.textContent = "Update nicht abgeschlossen";
        bar.style.background = "#ffb0a8";
      }
    });

    top.append(infoBox, button);
    banner.append(top, progressWrap);
    document.body.prepend(banner);
  }

  async function checkVersion() {
    if (checking) return;
    checking = true;
    try {
      const response = await fetch(VERSION_URL + "?check=" + Date.now(), { cache: "no-store" });
      if (!response.ok) return;
      const info = await response.json();
      const installedVersion = dismissedVersion();
      const effectiveVersion = compareVersions(installedVersion, APP_VERSION) > 0 ? installedVersion : APP_VERSION;
      if (info.version && compareVersions(info.version, effectiveVersion) > 0) showUpdate(info);
      else removeUpdate();
    } catch (_) {
      // Bei fehlender Verbindung bleibt das Dashboard normal nutzbar.
    } finally {
      checking = false;
    }
  }

  window.addEventListener("load", async () => {
    if ("serviceWorker" in navigator) {
      try {
        registration = await navigator.serviceWorker.getRegistration();
        if (!registration) registration = await navigator.serviceWorker.register("./service-worker.js");
        await registration.update();
      } catch (_) {}
    }
    await checkVersion();
    window.setInterval(checkVersion, 5 * 60 * 1000);
  });
})();
