# VEXORA Bot 1.1.6 – Testfreigabe für Vexora RP

## Neu
- Automatische Release-DMs an konfigurierte Bot-Developer/Owner und interne Bot-Teammitglieder, Bot-Moderatoren und Bot-Admins.
- Neue Bot-Teammitglieder erhalten direkt nach der Rollenzuweisung eine persönliche DM.
- Normale Nutzer erhalten Release-DMs weiterhin nur nach ausdrücklicher Anmeldung.
- Manuelle globale KI-DMs gehen ausschließlich an ausdrücklich angemeldete Empfänger; Serverbesitzer, Team und Absender werden dafür nicht automatisch ergänzt. Die automatischen Release-DMs an Bot-Owner und internes Team bleiben davon getrennt.

## Sicherheit – drei Schutzebenen
1. Worker-Request-Grenze: Origin-Allowlist, begrenzte Request-Größen und Sicherheitsheader.
2. Globaler Durable-Object-Rate-Limiter mit eigenen Limits pro Route und Client-IP.
3. Discord-Signatur-/Replay-Prüfung, OAuth-Sitzungen, Developer-Allowlist und serverbezogene Rechte-/Rollenhierarchieprüfungen.

- Der alte VEXORA-Security-Event-Endpunkt wurde entfernt. VEXORA Bot und VEXORA Security bleiben vollständig getrennt.
- Die Security-App besitzt eigene CSP-, API-Allowlist- und Supabase-RLS-Schutzebenen.

## Verbesserungen
- Worker und Node-Gateway führen Slash-Command-Registrierungen zusammen, statt gegenseitig Befehle zu überschreiben.
- Der Kündigungsbefehl verwendet den ASCII-Namen `/kuendigen`, damit beide Registrierungswege denselben Befehl verwenden.
- Interne Bot-Moderator-/Admin-Ränge werden auch bei globalen Verwarnungen geprüft.

## Firewall-Test
- Live-Smoke-Test nach dem Worker-Deployment: fremde Origin blockiert (403), zu große Requests blockiert (413), unsignierte Discord-Interaktion abgewiesen (401), alte Security-Bridge nicht vorhanden (404), 91. Anfrage im Minutenfenster rate-limited (429).

## Testhinweis
Dies ist die Testfreigabe für den RP-Server Vexora RP. Ein dauerhaft laufender Node.js-Gateway-Host ist für Gateway-Ereignisse wie Live-Logs, Join-/Leave-Meldungen und den Nachrichtenfilter zusätzlich erforderlich.
