# VEXORA Bot – Worker request firewall

This Worker is independent from VEXORA Security. The Security event endpoint and its HMAC/recipient configuration have been removed.

## Implemented edge checks

- Browser-origin allowlist: cross-origin browser requests are accepted only from the VEXORA dashboard origin.
- Dashboard API burst limit: best-effort limit of 90 requests per route and minute per Cloudflare client IP.
- Request-size guard: rejects declared request bodies above 1 MiB, except the dedicated music upload and Discord interaction routes.
- Security response headers are applied to CORS/API responses: nosniff, frame denial, referrer policy, HSTS, and restrictive permissions policy.
- CORS no longer permits the removed Security bridge signature headers.

## Limits

The in-memory burst counter is local to a Worker isolate. It is a useful abuse-friction layer, not a globally consistent quota, WAF, or volumetric DDoS defense. Content-Length checks do not replace streaming body limits. Configure Cloudflare's managed WAF, DDoS protections, and a durable/global rate-limiting rule in the Cloudflare dashboard for production protection.

Discord interaction signature verification and replay protection remain separate and continue to protect the Discord interaction endpoint.
