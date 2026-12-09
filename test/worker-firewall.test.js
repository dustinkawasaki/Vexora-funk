import test from "node:test";
import assert from "node:assert/strict";
import {
  enforceRequestBoundary,
  enforceGlobalRateLimit,
  VexoraApiRateLimiter,
} from "../src/security/workerFirewall.js";

const origin = "https://dustinkawasaki.github.io";

test("allows the configured dashboard origin", async () => {
  const request = {
    url: "https://vexora.example/health",
    method: "GET",
    headers: new Headers({ Origin: origin }),
    body: null,
    redirect: "follow",
  };
  const result = await enforceRequestBoundary(request, origin);
  assert.equal(result.response, undefined);
  assert.equal(result.request.url, request.url);
});

test("blocks an untrusted browser origin", async () => {
  const request = {
    url: "https://vexora.example/api/me",
    method: "GET",
    headers: new Headers({ Origin: "https://attacker.example" }),
    body: null,
    redirect: "follow",
  };
  const result = await enforceRequestBoundary(request, origin);
  assert.equal(result.response.status, 403);
  assert.deepEqual(await result.response.json(), { error: "origin_blocked" });
});

test("rejects an oversized request body while streaming", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1024 * 1024 + 1));
      controller.close();
    },
  });
  const request = {
    url: "https://vexora.example/api/config",
    method: "POST",
    headers: new Headers({ Origin: origin }),
    body,
    redirect: "follow",
  };
  const result = await enforceRequestBoundary(request, origin);
  assert.equal(result.response.status, 413);
});

test("rejects oversized declared Content-Length before reading the body", async () => {
  const request = {
    url: "https://vexora.example/api/config",
    method: "POST",
    headers: new Headers({ Origin: origin, "Content-Length": String(1024 * 1024 + 1) }),
    body: null,
    redirect: "follow",
  };
  const result = await enforceRequestBoundary(request, origin);
  assert.equal(result.response.status, 413);
});

test("rate-limits protected API routes through the global namespace", async () => {
  let captured;
  const env = {
    API_RATE_LIMITER: {
      idFromName: value => value,
      get: () => ({
        fetch: async (_url, init) => {
          captured = JSON.parse(init.body);
          return Response.json({ allowed: false, retryAfter: 17 });
        },
      }),
    },
  };
  const request = new Request("https://vexora.example/api/config", {
    headers: { "CF-Connecting-IP": "203.0.113.5" },
  });
  const response = await enforceGlobalRateLimit(request, env);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "17");
  assert.deepEqual(captured, { limit: 90, windowMs: 60_000 });
});

test("fails closed if the global limiter binding is missing", async () => {
  const request = new Request("https://vexora.example/api/config");
  const response = await enforceGlobalRateLimit(request, {});
  assert.equal(response.status, 503);
});

test("Durable Object enforces its configured window limit", async () => {
  const values = new Map();
  const storage = {
    transaction: async callback => callback({
      get: async key => values.get(key),
      put: async (key, value) => values.set(key, structuredClone(value)),
    }),
  };
  const limiter = new VexoraApiRateLimiter({ storage });
  const send = () => limiter.fetch(new Request("https://limiter/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ limit: 2, windowMs: 60_000 }),
  }));

  assert.equal((await (await send()).json()).allowed, true);
  assert.equal((await (await send()).json()).allowed, true);
  const blocked = await send();
  const result = await blocked.json();
  assert.equal(result.allowed, false);
  assert.ok(result.retryAfter >= 1);
});
