import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { UserRole } from "../models/User.js";
import { authenticateJwt, type AuthenticatedRequest } from "./auth.js";

interface MiddlewareResult {
  nextCalled: boolean;
  nextError?: unknown;
  statusCode?: number;
  body?: Record<string, unknown>;
  req: AuthenticatedRequest;
}

function runMiddleware(
  headers: Record<string, string | undefined>,
  body: Record<string, unknown> = {}
): MiddlewareResult {
  const req = {
    headers,
    body,
  } as unknown as AuthenticatedRequest;

  let statusCode: number | undefined;
  let responseBody: Record<string, unknown> | undefined;
  let nextCalled = false;
  let nextError: unknown;

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      responseBody = payload;
      return this;
    },
  };

  authenticateJwt(req, res as never, (err?: unknown) => {
    nextCalled = true;
    nextError = err;
  });

  return {
    nextCalled,
    nextError,
    statusCode,
    body: responseBody,
    req,
  };
}

describe("authenticateJwt middleware", () => {
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    process.env.JWT_SECRET = originalJwtSecret;
  });

  it("attaches verified user claims for a valid token and ignores body identity", () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const token = jwt.sign(
      {
        userId: "user-123",
        role: UserRole.SHOP_OWNER,
        shopId: "shop-456",
      },
      "test-jwt-secret",
      { expiresIn: "1h" }
    );

    const result = runMiddleware(
      { authorization: `Bearer ${token}` },
      { userId: "spoofed", role: UserRole.SUPER_ADMIN }
    );

    assert.equal(result.nextCalled, true);
    assert.equal(result.nextError, undefined);
    assert.deepEqual(result.req.user, {
      userId: "user-123",
      role: UserRole.SHOP_OWNER,
      shopId: "shop-456",
    });
  });

  it("rejects missing Authorization header with HTTP 401", () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const result = runMiddleware({});

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
    assert.equal(result.body?.error, "Authentication required");
  });

  it("rejects malformed Authorization header with HTTP 401", () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const result = runMiddleware({ authorization: "Basic abc123" });

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
    assert.equal(result.body?.error, "Authentication required");
  });

  it("rejects invalid token with HTTP 401", () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const token = jwt.sign(
      { userId: "user-123", role: UserRole.CUSTOMER },
      "wrong-secret"
    );

    const result = runMiddleware({ authorization: `Bearer ${token}` });

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
    assert.equal(result.body?.error, "Invalid or expired token");
  });

  it("rejects expired token with HTTP 401", () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const token = jwt.sign(
      { userId: "user-123", role: UserRole.CUSTOMER },
      "test-jwt-secret",
      { expiresIn: -10 }
    );

    const result = runMiddleware({ authorization: `Bearer ${token}` });

    assert.equal(result.nextCalled, false);
    assert.equal(result.statusCode, 401);
    assert.equal(result.body?.error, "Invalid or expired token");
  });
});
