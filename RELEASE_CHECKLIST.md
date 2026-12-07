# VEXORA Bot – Release checklist

This checklist distinguishes automated checks from tests that require a real Discord test server and the production host.

## Automated checks

- [ ] npm run check – syntax-check Node.js and Worker sources
- [ ] npm test – permission, command-manifest and local insult-filter unit tests
- [ ] Commit the generated package-lock.json and use npm ci on the production host
- [ ] GitHub Actions succeeds on the release branch
- [ ] Worker deploy workflow succeeds after an explicitly approved production release
- [ ] Worker /health responds with ok: true

## Required runtime configuration

### Cloudflare Worker

Set these as Worker secrets/variables in Cloudflare, not in source files:

- DISCORD_PUBLIC_KEY
- DISCORD_BOT_TOKEN
- DISCORD_APPLICATION_ID
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- SETUP_SECRET
- DASHBOARD_SESSION_SECRET
- Discord OAuth credentials and redirect/origin settings used by the dashboard
- BOT_DEVELOPER_IDS and/or VEXORA_DEVELOPER_IDS, as required by the deployed features

### Persistent Node.js Gateway host

- Node.js 22 or newer
- DISCORD_TOKEN
- DISCORD_CLIENT_ID
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- VEXORA_DEVELOPER_IDS
- VEXORA_AI_BRIDGE_URL and VEXORA_AI_BRIDGE_SECRET if direct-message AI is enabled
- Optional per-server role/channel IDs documented in the README

The Gateway must run as a persistent process. A successful Worker health check does not prove that the Gateway process is online.

## Required manual tests on a private test server

- [ ] Invite VEXORA with only the permissions it needs; confirm role hierarchy is correct.
- [ ] Confirm every command is present after both the Worker registrar and Node Gateway start.
- [ ] Test /help, /ai chat, server announcement preview/cancel/confirm, and global announcement permissions.
- [ ] Verify non-owners cannot publish server announcements and non-developers cannot use global broadcasts.
- [ ] Verify DM opt-in and opt-out, including that opt-out is respected for automatically enrolled users.
- [ ] Test moderation with an ordinary member, configured moderator, server owner, and a target with a higher role.
- [ ] Test support ticket creation, claiming, reassignment, private channel access, and closing.
- [ ] Test role assignment, employment offers, accept/reject, duty start/stop, and Euro balance operations.
- [ ] Test logs, welcome/goodbye, and dashboard OAuth/configuration with a non-owner and an owner.\n- [ ] Test the local insult filter with normal conversation, known insults, obfuscated spelling, custom terms and false positives; verify only manual review reports are created.\n- [ ] Test account quarantine for a new account, trusted-user exclusion, role hierarchy, DM opt-out and automatic role removal after expiry.\n- [ ] Test nuke protection on a disposable server using controlled channel/role deletions; verify the audit-log intent, owner/trusted-user exclusions, reversible write lock and restore.\n- [ ] Verify Dashboard channel and role pickers reject resources from other servers and non-text channels.
- [ ] Test backups and restore on a disposable test server before enabling automated protection.
- [ ] Load-test rate limits and multiple simultaneous interactions.

## Database privilege maintenance

The current public tables have no TRUNCATE, REFERENCES, or TRIGGER privileges for anon/authenticated. The project's default privileges could not be changed with the available database role. Every future table migration in public must explicitly revoke these privileges for anon and authenticated and verify grants after applying the migration.

## Safety defaults

Raid and Nuke protections can apply a server-wide write lock. They are disabled by default and require an explicit dashboard opt-in. Spam detection only reports activity and does not automatically punish members. The local insult filter reports possible matches for manual review only. Account quarantine is separately opt-in and should be tested on a disposable server.

## Release gate

Do not label the release production-ready until the automated checks and the manual test list above are complete. The Worker /health endpoint checks configuration presence; it is not an end-to-end Discord or Gateway health test.
