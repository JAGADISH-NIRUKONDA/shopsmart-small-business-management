import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { createRateLimiter } from "./rateLimit.js";

function invokeLimiter(
  limiter: ReturnType<typeof createRateLimiter>,
  ip: string
): { nextCalled: boolean; statusCode?: number; body?: unknown; retryAfter?: string } {
  let nextCalled = false;
  let statusCode: number | undefined;
  let body: unknown;
  let retryAfter: string | undefined;

  const req = { ip, socket: { remoteAddress: ip } } as unknown as Request;
  const res = {
    setHeader(name: string, value: string) {
      if (name.toLowerCase() === "retry-after") {
        retryAfter = value;
      }
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;

  limiter(req, res, () => {
    nextCalled = true;
  });

  return { nextCalled, statusCode, body, retryAfter };
}

describe("createRateLimiter middleware", () => {
  it("allows requests within the configured limit", () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });

    const first = invokeLimiter(limiter, "10.0.0.1");
    const second = invokeLimiter(limiter, "10.0.0.1");

    assert.equal(first.nextCalled, true);
    assert.equal(second.nextCalled, true);
  });

  it("returns HTTP 429 with Retry-After when limit is exceeded", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      message: "Rate limit exceeded",
    });

    invokeLimiter(limiter, "10.0.0.2");
    invokeLimiter(limiter, "10.0.0.2");
    const blocked = invokeLimiter(limiter, "10.0.0.2");

    assert.equal(blocked.nextCalled, false);
    assert.equal(blocked.statusCode, 429);
    assert.deepEqual(blocked.body, { error: "Rate limit exceeded" });
    assert.ok(Number(blocked.retryAfter) >= 1);
  });

  it("tracks different client IPs independently", () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 1 });

    const clientA = invokeLimiter(limiter, "10.0.0.3");
    const clientB = invokeLimiter(limiter, "10.0.0.4");

    assert.equal(clientA.nextCalled, true);
    assert.equal(clientB.nextCalled, true);
  });
});
