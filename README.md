# VEXORA Bot

Discord-Bot und Dashboard für VEXORA.

## Funktionen

- Slash-Befehle: `/vexora-status`, `/vexora-hilfe`, `/warn`, `/kick`, `/ban`, `/clear`
- KI-Direktnachrichten: VEXORA antwortet auf normale Textnachrichten direkt im privaten Chat, ohne Slash-Befehl oder Präfix.
- Serverbeitritt: Bei neu hinzugefügten Servern erhalten konfigurierte VEXORA-Developer Servername, ID, Besitzer und Mitgliederzahl per DM; die Bot-Aktivität zeigt die aktuelle Serveranzahl.
- Globale Bot-Rollen: Developer vergeben interne Teammitglied-, Moderator- und Admin-Ränge; neue Teammitglieder erhalten sofort eine DM. Bot-Inhaber, interne Teamrollen und ausdrücklich angemeldete Konten erhalten Release-DMs.
- Updates: Bot-Developer/Owner und interne Bot-Teamrollen erhalten automatische Release-DMs; andere Nutzer nur nach ausdrücklicher DM-Anmeldung.
- Globale Moderation: `/bot warn` speichert eine Verwarnung anhand der Discord-ID serverübergreifend
- Personalverwaltung: `/promote`, `/demote`, `/einstellen`, `/feuern`
- Fraktionen: Polizei, Rettungsdienst und Feuerwehr über Discord-Rollen
- Funk: `/funk` sendet in den konfigurierten Funkkanal
- Willkommens- und Abschiedsnachrichten
- Logs für Beitritte, Austritte, gelöschte/bearbeitete Nachrichten, Bans, Rollen und Kanäle
- KI-Beleidigungsfilter ist standardmäßig deaktiviert und muss pro Server ausdrücklich aktiviert werden; Treffer werden zur manuellen Teamprüfung gemeldet, ohne automatische Strafe
- Spam-Schutz und Raid-Schutz sind standardmäßig aktiviert; Spam wird nur gemeldet, während eine erkannte Beitrittswelle mit mehreren sehr neuen Konten eine rückgängig machbare Schreibsperre auslösen kann
- Nuke-Schutz ist standardmäßig aktiviert und prüft Discord-Audit-Logs minütlich; ab vier Kanal-/Rollenlöschungen desselben Akteurs innerhalb von zwei Minuten kann VEXORA verwaltbare Adminrechte pausieren und eine rückgängig machbare Schreibsperre setzen; vertrauenswürdige IDs werden ausgenommen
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

Node.js 20 oder neuer wird benötigt. Startbefehl:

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

Die Slash-Befehle werden nach dem Start in allen Servern registriert, auf denen VEXORA installiert ist. Beim Hinzufügen des Bots zu einem weiteren Server werden sie dort ebenfalls registriert.

Die im Dashboard gespeicherten Kanal-, Moderatorrollen- und Filterwerte überschreiben die entsprechenden Standardwerte für den ausgewählten Server. Der KI-Filter ist standardmäßig ausgeschaltet. Wenn ein Server-Owner ihn ausdrücklich aktiviert, sendet VEXORA Nachrichteninhalte zur Klassifikation an Cloudflare Workers AI und meldet mögliche Treffer an den konfigurierten Filter-Meldekanal. Es gibt keine automatische Strafe; Moderatoren entscheiden manuell. Das Workers-AI-Free-Kontingent ist begrenzt und kann bei Überschreitung je nach Cloudflare-Tarif kostenpflichtig werden. Der Spam-Schutz meldet nur; der Raid-Schutz sperrt erst bei mindestens acht Beitritten in 15 Sekunden, sechs unterschiedlichen Konten und mindestens vier Konten, die jünger als sieben Tage sind. Der Nuke-Schutz läuft über den minütlichen Cloudflare-Cron-Trigger und benötigt Audit-Log-Zugriff sowie passende Bot-Berechtigungen.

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

## VEXORA Security – eigenständig

VEXORA Security ist vollständig vom Discord-Bot getrennt. Es gibt keine Bot-Webhook-Route, keinen gemeinsamen Ereignis-Schlüssel und keine Kamera- oder Alarmweiterleitung an Discord. Die Security-App nutzt ausschließlich ihr eigenes Supabase-Projekt und ihre eigenen Schutzregeln.

## Rechteprüfung

- **Server-Owner:** der echte Discord-Serverinhaber oder eine konfigurierte Rolle aus `OWNER_ROLE_IDS`.
- **Server-Moderator:** eine Rolle aus `MODERATOR_ROLE_IDS`; der Server-Owner zählt ebenfalls als Moderator.
- **Leitstelle:** nur Rollen-IDs aus `VEXORA_DISPATCHER_ROLE_IDS`.
- **Moderationsaktionen:** VEXORA prüft die Discord-Berechtigung des ausführenden Mitglieds, die nötige Bot-Berechtigung und die Rollen-Hierarchie. Höhere Rollen, der Server-Owner und der Bot selbst können nicht von einem niedrigeren Akteur verwaltet werden.
- **Interne Bot-Ränge:** `teammitglied`, `moderator` und `admin` werden global in `vexora_bot_users` gespeichert und sind keine Discord-Serverrollen. Nur konfigurierte Developer-IDs dürfen sie über das Dashboard vergeben. Teammitglieder bekommen Release-DMs; Moderator/Admin bekommen zusätzlich interne Bot-Funktionen. Globale Bot-Sperren dürfen nur Admins/Developer verwalten.
- `VEXORA_BOT_MODERATOR_IDS` bleibt als zusätzliche ältere Freigabeliste für `/bot warn` erhalten.

Die Server-Rollen werden anhand ihrer Discord-Rollen-IDs geprüft, nicht anhand der sichtbaren Rollennamen.
