# Changelog

## 1.1.6 – Release hardening

- Hardened private VEXORA database table privileges for public client roles.
- Made raid and nuke server-wide lockdown protections explicit opt-in settings.
- Prevented the Worker and Node Gateway command registrars from overwriting commands registered by the other runtime.
- Added automated permission and command-manifest tests.
- Added a release checklist separating automated checks from required live Discord tests.\n- Replaced AI-based insult classification with a local configurable word filter and manual review reports.\n- Added opt-in account-age quarantine with persisted expiry and automatic role removal.\n- Added event-driven audit-log nuke detection and reversible channel lockdown.\n- Added dashboard Origin checks and server-side validation of channel and role references.\n- Deferred slow kick/ban/mute interactions to avoid Discord acknowledgement timeouts.
