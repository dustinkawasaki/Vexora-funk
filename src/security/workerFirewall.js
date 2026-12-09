const SECURITY_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

function blocked(status, error, extra = {}) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { ...SECURITY_HEADERS, ...extra },
  });
}

export async function enforceRequestBoundary(request, allowedOrigin) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== allowedOrigin) return { response: blocked(403, "origin_blocked") };

  const path = new URL(request.url).pathname;
  const maxBytes = path === "/api/music/send" ? 9 * 1024 * 1024 : 1024 * 1024;
  const declared = request.headers.get("Content-Length");
  if (declared !== null) {
    if (!/^\\d+$/.test(declared)) return { response: blocked(400, "invalid_content_length") };
    if (Number(declared) > maxBytes) return { response: blocked(413, "request_too_large") };
  }

  if (!request.body || request.method === "GET" || request.method === "HEAD") {
    return { request };
  }

  try {
    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        reader.cancel().catch(() => null);
        return { response: blocked(413, "request_too_large") };
      }
      chunks.push(value);
    }

    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const forwarded = new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body,
      redirect: request.redirect,
    });
    return { request: forwarded };
  } catch {
    return { response: blocked(400, "invalid_request_body") };
  }
}
function ratePolicy(path) {
  if (path === "/api/music/send") return { limit: 6, windowMs: 60_000 };
  if (path.startsWith("/api/")) return { limit: 90, windowMs: 60_000 };
  if (path === "/auth/login" || path === "/auth/callback") return { limit: 20, windowMs: 60_000 };
  if (path === "/setup/register") return { limit: 5, windowMs: 60_000 };
  if (path === "/internal/update/notify") return { limit: 10, windowMs: 60_000 };
  return null;
}

export async function enforceGlobalRateLimit(request, env) {
  const path = new URL(request.url).pathname;
  const policy = ratePolicy(path);
  if (!policy) return null;
  if (!env?.API_RATE_LIMITER) return blocked(503, "rate_limiter_unavailable");

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(ip + "|" + path),
  );
  const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  try {
    const id = env.API_RATE_LIMITER.idFromName("vexora-api:" + key);
    const stub = env.API_RATE_LIMITER.get(id);
    const response = await stub.fetch("https://vexora-rate-limit/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(policy),
    });
    if (!response.ok) return blocked(503, "rate_limiter_unavailable");
    const result = await response.json();
    if (result.allowed !== true) {
      const retryAfter = Math.max(1, Number(result.retryAfter) || 60);
      return blocked(429, "rate_limited", { "Retry-After": String(retryAfter) });
    }
    return null;
  } catch {
    return blocked(503, "rate_limiter_unavailable");
  }
}

export class VexoraApiRateLimiter {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/check") {
      return blocked(404, "not_found");
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return blocked(400, "invalid_json");
    }
    const limit = Number(body?.limit);
    const windowMs = Number(body?.windowMs);
    if (!Number.isInteger(limit) || limit < 1 || limit > 300 ||
        !Number.isInteger(windowMs) || windowMs < 1_000 || windowMs > 300_000) {
      return blocked(400, "invalid_rate_policy");
    }

    const now = Date.now();
    let result;
    await this.ctx.storage.transaction(async transaction => {
      const saved = await transaction.get("bucket");
      const bucket = !saved || now - saved.startedAt >= windowMs
        ? { startedAt: now, count: 0 }
        : saved;

      if (bucket.count >= limit) {
        result = {
          allowed: false,
          remaining: 0,
          retryAfter: Math.ceil((windowMs - (now - bucket.startedAt)) / 1000),
        };
      } else {
        bucket.count += 1;
        await transaction.put("bucket", bucket);
        result = { allowed: true, remaining: Math.max(0, limit - bucket.count) };
      }
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  }
}
