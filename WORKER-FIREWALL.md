# VEXORA Bot – drei unabhängige Schutzebenen

VEXORA Bot ist technisch und organisatorisch von VEXORA Security getrennt. Es gibt keinen Security-Webhook, keine Kamera-Event-Route und keinen Bot-Worker-Zugriff aus VEXORA Security.

## 1. Request-Grenze im Worker
- Browser-Requests mit Origin werden nur vom VEXORA-Dashboard-Origin akzeptiert.
- Request-Bodies werden begrenzt: 1 MiB allgemein, 9 MiB nur für den begrenzten WAV-Upload.
- Sicherheitsheader werden an API-/CORS-Antworten gesetzt.
- Nicht erlaubte Origins und zu große Bodies werden vor dem eigentlichen Handler abgewiesen.

## 2. Globaler Rate-Limiter
- Ein Durable Object zählt Requests zentral und konsistent pro Client-IP und Route.
- Standard-API: 90 Requests pro Minute.
- Login/Callback: 20 pro Minute; Setup-Registrierung: 5 pro Minute; Musik-Upload: 6 pro Minute.
- Der Worker blockiert bei Ausfall des Limiters geschützt mit HTTP 503, statt die Schutzprüfung still zu überspringen.
- Discord-Interaktionen bleiben durch Discord-Ed25519-Signaturprüfung und Replay-Schutz abgesichert.

## 3. Identität und Berechtigungen
- Discord-Interaktionen benötigen eine gültige Ed25519-Signatur und werden gegen Replay geprüft.
- Dashboard-Endpunkte benötigen eine gültige OAuth-Sitzung.
- Globale Teamverwaltung ist auf die konfigurierten Developer-IDs beschränkt.
- Serveraktionen prüfen echte Discord-Serverrechte, konfigurierte Rollen und Rollen-Hierarchie.

## Grenzen
Diese drei Ebenen sind keine drei separaten Cloudflare-Netzwerk-WAFs. Die Worker-Grenze und der Durable-Object-Limiter schützen die Anwendung; die Berechtigungsprüfung schützt einzelne Aktionen. Der Worker läuft derzeit auf `workers.dev`. Eine Cloudflare Managed WAF auf einer eigenen Domain ist ein zusätzlicher, separat zu konfigurierender Perimeterschutz. Kein Rate-Limit garantiert Schutz vor volumetrischen DDoS-Angriffen.
