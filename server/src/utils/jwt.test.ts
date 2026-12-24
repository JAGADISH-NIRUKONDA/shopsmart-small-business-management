import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { UserRole } from "../models/User.js";
import { signAccessToken } from "./jwt.js";

describe("signAccessToken utility", () => {
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalExpiresIn = process.env.JWT_ACCESS_EXPIRES_IN;

  afterEach(() => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }

    if (originalExpiresIn === undefined) {
      delete process.env.JWT_ACCESS_EXPIRES_IN;
    } else {
      process.env.JWT_ACCESS_EXPIRES_IN = originalExpiresIn;
    }
  });

  it("throws when JWT_SECRET is missing or empty", () => {
    delete process.env.JWT_SECRET;
    assert.throws(
      () => signAccessToken({ userId: "u1", role: UserRole.CUSTOMER }),
      /JWT_SECRET is not configured/
    );

    process.env.JWT_SECRET = "   ";
    assert.throws(
      () => signAccessToken({ userId: "u1", role: UserRole.CUSTOMER }),
      /JWT_SECRET is not configured/
    );
  });

  it("signs token with userId, role, and optional shopId", () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const token = signAccessToken({
      userId: "user-1",
      role: UserRole.SHOP_OWNER,
      shopId: "shop-1",
    });

    const decoded = jwt.verify(token, "test-jwt-secret") as jwt.JwtPayload;
    assert.equal(decoded.userId, "user-1");
    assert.equal(decoded.role, UserRole.SHOP_OWNER);
    assert.equal(decoded.shopId, "shop-1");
  });

  it("applies JWT_ACCESS_EXPIRES_IN configuration", () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    process.env.JWT_ACCESS_EXPIRES_IN = "2h";

    const token = signAccessToken({
      userId: "user-2",
      role: UserRole.SUPER_ADMIN,
    });

    const decoded = jwt.verify(token, "test-jwt-secret") as jwt.JwtPayload;
    assert.ok(decoded.exp && decoded.iat);
    assert.equal(decoded.exp - decoded.iat, 7200);
    assert.equal("shopId" in decoded, false);
  });
});
