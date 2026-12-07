# VEXORA Bot

Discord-Bot und Dashboard für VEXORA.

## Funktionen

- Slash-Befehle: `/vexora-status`, `/vexora-hilfe`, `/warn`, `/kick`, `/ban`, `/clear`
- KI-Direktnachrichten: VEXORA antwortet auf normale Textnachrichten direkt im privaten Chat, ohne Slash-Befehl oder Präfix.
- Serverbeitritt: Bei neu hinzugefügten Servern erhalten konfigurierte VEXORA-Developer Servername, ID, Besitzer und Mitgliederzahl per DM; die Bot-Aktivität zeigt die aktuelle Serveranzahl.
- Globale Bot-Rollen: Änderungen an Teammitglied-, Moderator- und Admin-Rollen werden ausschließlich an konfigurierte VEXORA-Developer gemeldet.
- Updates: Serverbesitzer erhalten bei jeder neuen Dashboard-Version eine DM mit Versionshinweisen.
- Globale Moderation: `/bot warn` speichert eine Verwarnung anhand der Discord-ID serverübergreifend
- Personalverwaltung: `/promote`, `/demote`, `/einstellen`, `/feuern`
- Fraktionen: Polizei, Rettungsdienst und Feuerwehr über Discord-Rollen
- Funk: `/funk` sendet in den konfigurierten Funkkanal
- Willkommens- und Abschiedsnachrichten
- Logs für Beitritte, Austritte, gelöschte/bearbeitete Nachrichten, Bans, Rollen und Kanäle
- Lokaler regelbasierter Beleidigungsfilter ohne KI: eingebaute deutsche/englische Wortliste plus bis zu 30 eigene Begriffe pro Server; Treffer werden zur manuellen Teamprüfung gemeldet, ohne automatische Strafe
- Spam-Schutz meldet verdächtige Aktivität ohne automatische Strafe. Raid- und Nuke-Schutz sind standardmäßig deaktiviert und müssen vom Server-Owner im Dashboard ausdrücklich aktiviert werden, da sie eine rückgängig machbare serverweite Schreibsperre auslösen können
- Optionaler Nuke-Schutz über den dauerhaften Node-Gateway-Dienst: ab drei Kanal-/Rollenlöschungen desselben Nicht-Owner-Kontos innerhalb von 15 Sekunden kann VEXORA eine rückgängig machbare Schreibsperre für verbleibende Textkanäle setzen; vertrauenswürdige IDs werden ausgenommen\n- Optionale Account-Quarantäne: sehr junge Konten können eine konfigurierbare Quarantäne-Rolle für 1–30 Tage erhalten; die Rolle wird nach Ablauf automatisch entfernt
- Owner-/Moderator-Zugriff und Prüfung der Rollen-Hierarchie

## Globale Verwarnungen

- `/bot warn` nimmt eine Discord-ID und einen nachvollziehbaren Grund entgegen.
- Nur IDs aus `VEXORA_DEVELOPER_IDS` oder `VEXORA_BOT_MODERATOR_IDS` dürfen den Befehl verwenden.
- Einträge werden in `public.vexora_global_warnings` gespeichert; nur der vertrauenswürdige Node.js-Gateway-Prozess greift mit dem geheimen Service-Role-Key darauf zu.
- Wenn ein betroffenes Konto einem Server mit VEXORA beitritt, erscheint ein Hinweis im konfigurierten Moderations-Logkanal. Der Kanal muss für @everyone gesperrt sein; andernfalls sendet VEXORA dort keine vertraulichen Warnungsdetails.
- Globale Verwarnungen lösen niemals automatisch einen Kick oder Bann aus. Das Team prüft den Kontext manuell.

## Architektur

- Das Dashboard speichert Server-Einstellungen in Supabase.
- Der Cloudflare Worker verarbeitet Discord-Interaktionen, OAuth und die Dashboard-API.
- Das Gateway-Programm in `src/index.js` verbindet sich dauerhaft mit Discord und führt Live-Ereignisse aus.
- Der Gateway-Prozess muss separat auf einem dauerhaft laufenden Node.js-Host gestartet werden. Ein normaler request-basierter Worker hält keine Discord-Gateway-Verbindung offen.
- Der Gateway-Prozess liest die Server-Einstellungen aus Supabase und aktualisiert seinen Cache alle 10 Sekunden.

## Gateway-Host einrichten

Node.js 22 oder neuer wird benötigt. Startbefehl:

```bash
npm install
npm start
```

Diese Variablen müssen im privaten Host-Dashboard gesetzt werden:

- `DISCORD_TOKEN` – Bot-Token
- `DISCORD_CLIENT_ID` – Discord Application ID
- `DISCORD_GUILD_ID` – optionaler Fallback, falls beim Start keine Server gefunden werden
- `VEXORA_DEVELOPER_IDS` – freigegebene Discord-User-ID(s) des Developers, kommagetrennt; diese IDs erhalten Serverbeitritts- und globale Bot-Rollenmeldungen
- `VEXORA_AI_BRIDGE_URL` – Basis-URL des bereitgestellten Cloudflare Workers, z. B. die Workers-URL aus dem Cloudflare-Dashboard
- `VEXORA_AI_BRIDGE_SECRET` – gemeinsames Geheimnis für die KI-DM-Verbindung; denselben Wert zusätzlich als Worker-Secret `VEXORA_AI_BRIDGE_SECRET` setzen
- `VEXORA_BOT_MODERATOR_IDS` – Discord-User-IDs der globalen Bot-Moderatoren, kommagetrennt
- `SUPABASE_URL` und `SUPABASE_SERVICE_ROLE_KEY` – nur für den Gateway-Prozess, niemals im Browser
- `OWNER_ROLE_IDS` und optional `MODERATOR_ROLE_IDS`
- optional `LOG_CHANNEL_ID`, `WELCOME_CHANNEL_ID`, `GOODBYE_CHANNEL_ID`, `FUNK_CHANNEL_ID`
- optional `POLICE_ROLE_ID`, `EMS_ROLE_ID`, `FIRE_ROLE_ID`

Die Slash-Befehle werden nach dem Start in allen Servern registriert, auf denen VEXORA installiert ist. Beim Hinzufügen des Bots zu einem weiteren Server werden sie dort ebenfalls registriert. Worker- und Gateway-Registrierung führen ihre Befehlslisten zusammen, damit Befehle der jeweils anderen Laufzeit nicht entfernt werden.

Die im Dashboard gespeicherten Kanal-, Moderatorrollen- und Filterwerte überschreiben die entsprechenden Standardwerte für den ausgewählten Server. Der Beleidigungsfilter läuft vollständig lokal im Node-Gateway: Es wird kein Nachrichtentext an Cloudflare Workers AI zur Beleidigungserkennung gesendet. Die Wortliste erkennt bekannte Begriffe und einfache Schreibvarianten; sie kann Kontext, Ironie und neue Beleidigungen nicht vollständig erkennen. Eigene Begriffe können pro Server ergänzt werden. Treffer landen im Meldekanal und lösen keine automatische Strafe aus. Neue Server-Konfigurationen starten mit aktiviertem Filter; bestehende Server behalten ihre gespeicherte Einstellung. Zum Speichern muss ein gültiger Melde- oder Moderationskanal gewählt sein. Der Spam-Schutz meldet ab 12 Nachrichten/5 Sekunden eines Kontos oder 40 Nachrichten/5 Sekunden von mindestens fünf Konten. Der Raid-Schutz reagiert ab acht Beitritten in 15 Sekunden, mindestens sechs unterschiedlichen Konten und mindestens vier Konten, die jünger als sieben Tage sind. Der Nuke-Schutz nutzt das Discord-Gateway-Audit-Log-Event und benötigt den Gateway-Intent „Guild Moderation“, „Audit-Log einsehen“ und „Kanäle verwalten“. Die Account-Quarantäne benötigt „Rollen verwalten“ und eine Quarantäne-Rolle unterhalb der Bot-Rolle.

Aktiviere im Discord Developer Portal die Intents `Server Members Intent` und `Message Content Intent`. Für die KI-Direktnachrichten müssen `VEXORA_AI_BRIDGE_URL` und `VEXORA_AI_BRIDGE_SECRET` im Gateway-Host gesetzt sein. Das Secret muss zusätzlich als Worker-Secret `VEXORA_AI_BRIDGE_SECRET` hinterlegt sein. Verwende für beide Hosts dasselbe zufällige, lange Geheimnis und veröffentliche es niemals. Die Bot-Rolle muss oberhalb der Rollen liegen, die sie verwalten soll. Vergib nur notwendige Discord-Berechtigungen.

**Geheimnisse niemals in Chats oder GitHub veröffentlichen.** Tokens und Service-Role-Keys gehören ausschließlich in die Secret-/Environment-Einstellungen des Hosts.

## Hinweis zu kostenlosem Hosting

Ein dauerhaft verbundener Discord-Gateway-Bot benötigt einen Prozess, der durchgehend laufen kann. Kostenlose Web-Hosting-Stufen können solche Prozesse pausieren oder neu starten. Prüfe die aktuellen Bedingungen des Hosts, bevor du dich darauf verlässt.

## Grenzen

- Für vollständigen Nuke-/Raid-Schutz braucht die Bot-Rolle mindestens „Audit-Log einsehen“, „Kanäle verwalten“ und „Rollen verwalten“; der Einladungslink fordert zusätzlich die für Moderation, Logs und Nachrichten nötigen Rechte an.
- Der Bot kann nur Aktionen ausführen, für die er auf dem jeweiligen Server Rechte besitzt.
- Spam- und Raid-Erkennung melden verdächtige Aktivität; sie bannen oder kicken niemanden automatisch.
- Discord-Bulk-Delete überspringt Nachrichten, die älter als 14 Tage sind.
- Globale Verwarnungen sind vertrauliche Moderationshinweise und keine automatische Sanktion.

## VEXORA SECURITY – one-way camera event bridge
The Cloudflare Worker accepts signed event-only POST requests at `/api/security/event` and sends a Discord DM to exactly one server-configured recipient. It does not expose camera-control, video, image, microphone, audio, or camera-query endpoints.

Configure these Worker settings in Cloudflare:
- Secret `VEXORA_SECURITY_EVENT_SECRET`: exactly 64 hexadecimal characters; same value generated once in VEXORA Security.
- Variable `VEXORA_SECURITY_ALERT_USER_ID`: the one Discord user ID that should receive security DMs.
- Existing secret `DISCORD_BOT_TOKEN`: required for Discord DM delivery.

The request uses HMAC-SHA-256 over `timestamp + "." + raw JSON body`; timestamps older than 90 seconds are rejected. Only the event types `motion`, `camera_offline`, `camera_online`, `battery_low`, `security_update`, and `test_alarm` are accepted. Payloads are restricted to event ID, event type, camera name, and a short text detail. Mentions are disabled in the outgoing Discord message.

The endpoint is ingress-only: it does not return camera data or provide any reverse command channel. Discord delivery requires the recipient to allow DMs from the bot and the bot token to be valid. This bridge sends data to Cloudflare and Discord; it is therefore an external notification path, not a fully local-only connection.


## Release-Prüfung

Vor einem öffentlichen Release müssen die automatisierten Prüfungen und die manuellen Tests aus [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md) abgeschlossen sein. Der Worker-Health-Endpunkt prüft nur die Konfigurationspräsenz und ersetzt keinen Live-Test des dauerhaften Node.js-Gateways.


## Datenbank-Sicherheit

Die VEXORA-Tabellen werden serverseitig über den Service-Role-Key angesprochen. Öffentliche Rollen besitzen keine direkten Rechte auf die privaten Bot-Tabellen. Zusätzlich wurden TRUNCATE-, REFERENCES- und TRIGGER-Rechte für anon und authenticated aus bestehenden Tabellen im public-Schema entfernt. Bei jeder zukünftigen Tabellenmigration müssen diese Rechte erneut ausdrücklich ausgeschlossen werden; die projektweiten Standardrechte konnten wegen fehlender Eigentümerrechte nicht angepasst werden.
