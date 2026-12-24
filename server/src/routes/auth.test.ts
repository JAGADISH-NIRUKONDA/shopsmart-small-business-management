import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { User, UserRole } from "../models/User.js";
import { hashRefreshToken } from "../utils/refreshToken.js";
import authRouter from "./auth.js";

interface JsonResponse {
  status: number;
  body: Record<string, unknown>;
}

async function postAuth(
  path:
    | "/api/auth/register"
    | "/api/auth/login"
    | "/api/auth/refresh"
    | "/api/auth/logout",
  payload: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<JsonResponse> {
  const app = express();
  app.use("/api/auth", authRouter);
  app.use(errorHandler);

  return new Promise<JsonResponse>((resolve, reject) => {
    let statusCode = 200;

    const req = {
      method: "POST",
      url: path,
      originalUrl: path,
      headers: { "content-type": "application/json", ...headers },
      body: payload,
    };

    const res = {
      statusCode: 200,
      status(code: number) {
        statusCode = code;
        this.statusCode = code;
        return this;
      },
      json(data: Record<string, unknown>) {
        resolve({ status: statusCode, body: data });
        return this;
      },
      setHeader() {
        return this;
      },
      getHeader() {
        return undefined;
      },
    };

    (app as unknown as (
      req: unknown,
      res: unknown,
      next: (err?: unknown) => void
    ) => void)(req, res, (err?: unknown) => {
      if (err) {
        reject(err);
      }
    });
  });
}

describe("POST /api/auth/register", () => {
  const originalFindOne = User.findOne.bind(User);
  const originalCreate = User.create.bind(User);

  afterEach(() => {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  });

  it("rejects SUPER_ADMIN registration", async () => {
    const { status, body } = await postAuth("/api/auth/register", {
      name: "Admin",
      email: "admin@shopsmart.com",
      password: "Password123!",
      role: UserRole.SUPER_ADMIN,
      shopId: new mongoose.Types.ObjectId().toString(),
    });

    assert.equal(status, 400);
    assert.equal(body.error, "Validation failed");
  });

  it("requires valid shopId for allowed roles", async () => {
    const { status, body } = await postAuth("/api/auth/register", {
      name: "Owner",
      email: "owner@shopsmart.com",
      password: "Password123!",
      role: UserRole.SHOP_OWNER,
    });

    assert.equal(status, 400);
    assert.equal(body.error, "Validation failed");
  });

  it("returns 409 for duplicate email", async () => {
    User.findOne = (() => ({
      lean: async () => ({ _id: new mongoose.Types.ObjectId() }),
    })) as unknown as typeof User.findOne;

    const { status, body } = await postAuth("/api/auth/register", {
      name: "Owner",
      email: "owner@shopsmart.com",
      password: "Password123!",
      role: UserRole.SHOP_OWNER,
      shopId: new mongoose.Types.ObjectId().toString(),
    });

    assert.equal(status, 409);
    assert.equal(body.error, "Email is already registered");
  });

  it("registers user with hashed password and returns safe user without passwordHash", async () => {
    const shopId = new mongoose.Types.ObjectId().toString();
    let savedPasswordHash = "";

    User.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof User.findOne;

    User.create = (async (doc: Record<string, unknown>) => {
      savedPasswordHash = String(doc.passwordHash ?? "");
      const instance = new User(doc);
      return instance;
    }) as unknown as typeof User.create;

    const { status, body } = await postAuth("/api/auth/register", {
      name: "Jane Owner",
      email: "  Jane@ShopSmart.com ",
      password: "Password123!",
      phone: "555-0100",
      role: UserRole.SHOP_OWNER,
      shopId,
    });

    assert.equal(status, 201);
    assert.ok(savedPasswordHash.startsWith("$2"));
    assert.notEqual(savedPasswordHash, "Password123!");

    const user = body.user as Record<string, unknown>;
    assert.equal(user.email, "jane@shopsmart.com");
    assert.equal(user.role, UserRole.SHOP_OWNER);
    assert.equal("passwordHash" in user, false);
  });
});

describe("POST /api/auth/login", () => {
  const originalFindOne = User.findOne.bind(User);
  const originalRefreshCreate = RefreshToken.create.bind(RefreshToken);
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    User.findOne = originalFindOne;
    RefreshToken.create = originalRefreshCreate;
    process.env.JWT_SECRET = originalJwtSecret;
  });

  it("rejects missing fields with HTTP 400", async () => {
    const { status, body } = await postAuth("/api/auth/login", {
      email: "owner@shopsmart.com",
    });

    assert.equal(status, 400);
    assert.equal(body.error, "Validation failed");
  });

  it("rejects unknown email with HTTP 401", async () => {
    User.findOne = (() => ({
      select: async () => null,
    })) as unknown as typeof User.findOne;

    const { status, body } = await postAuth("/api/auth/login", {
      email: "unknown@shopsmart.com",
      password: "Password123!",
    });

    assert.equal(status, 401);
    assert.equal(body.error, "Invalid email or password");
  });

  it("rejects inactive user with HTTP 401", async () => {
    const passwordHash = await bcrypt.hash("Password123!", 4);
    const user = new User({
      name: "Inactive Owner",
      email: "inactive@shopsmart.com",
      passwordHash,
      role: UserRole.SHOP_OWNER,
      shopId: new mongoose.Types.ObjectId(),
      isActive: false,
    });

    User.findOne = (() => ({
      select: async () => user,
    })) as unknown as typeof User.findOne;

    const { status, body } = await postAuth("/api/auth/login", {
      email: "inactive@shopsmart.com",
      password: "Password123!",
    });

    assert.equal(status, 401);
    assert.equal(body.error, "Invalid email or password");
  });

  it("rejects invalid password with HTTP 401", async () => {
    const passwordHash = await bcrypt.hash("CorrectPassword123!", 4);
    const user = new User({
      name: "Owner",
      email: "owner@shopsmart.com",
      passwordHash,
      role: UserRole.SHOP_OWNER,
      shopId: new mongoose.Types.ObjectId(),
      isActive: true,
    });

    User.findOne = (() => ({
      select: async () => user,
    })) as unknown as typeof User.findOne;

    const { status, body } = await postAuth("/api/auth/login", {
      email: "owner@shopsmart.com",
      password: "WrongPassword!",
    });

    assert.equal(status, 401);
    assert.equal(body.error, "Invalid email or password");
  });

  it("returns signed JWT and safe user on successful login", async () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const shopId = new mongoose.Types.ObjectId();
    const passwordHash = await bcrypt.hash("Password123!", 4);
    const user = new User({
      name: "Owner",
      email: "owner@shopsmart.com",
      passwordHash,
      role: UserRole.SHOP_OWNER,
      shopId,
      isActive: true,
    });

    User.findOne = (() => ({
      select: async () => user,
    })) as unknown as typeof User.findOne;

    RefreshToken.create = (async (doc: Record<string, unknown>) => {
      return new RefreshToken(doc);
    }) as unknown as typeof RefreshToken.create;

    const { status, body } = await postAuth("/api/auth/login", {
      email: "  OWNER@ShopSmart.com ",
      password: "Password123!",
    });

    assert.equal(status, 200);
    assert.equal(typeof body.token, "string");
    assert.equal(typeof body.refreshToken, "string");

    const decoded = jwt.verify(
      body.token as string,
      "test-jwt-secret"
    ) as jwt.JwtPayload;
    assert.equal(decoded.userId, user._id.toString());
    assert.equal(decoded.role, UserRole.SHOP_OWNER);
    assert.equal(decoded.shopId, shopId.toString());

    const returnedUser = body.user as Record<string, unknown>;
    assert.equal(returnedUser.email, "owner@shopsmart.com");
    assert.equal("passwordHash" in returnedUser, false);
  });
});

describe("POST /api/auth/refresh", () => {
  const originalRefreshFindOne = RefreshToken.findOne.bind(RefreshToken);
  const originalRefreshCreate = RefreshToken.create.bind(RefreshToken);
  const originalUserFindById = User.findById.bind(User);
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    RefreshToken.findOne = originalRefreshFindOne;
    RefreshToken.create = originalRefreshCreate;
    User.findById = originalUserFindById;
    process.env.JWT_SECRET = originalJwtSecret;
  });

  it("rejects missing refreshToken with HTTP 400", async () => {
    const { status, body } = await postAuth("/api/auth/refresh", {});
    assert.equal(status, 400);
    assert.equal(body.error, "Validation failed");
  });

  it("rejects unknown/invalid refreshToken with HTTP 401", async () => {
    RefreshToken.findOne = (async () => null) as unknown as typeof RefreshToken.findOne;

    const { status, body } = await postAuth("/api/auth/refresh", {
      refreshToken: "unknown-token",
    });

    assert.equal(status, 401);
    assert.equal(body.error, "Invalid refresh token");
  });

  it("rejects expired refreshToken with HTTP 401", async () => {
    const expired = new RefreshToken({
      userId: new mongoose.Types.ObjectId(),
      tokenHash: hashRefreshToken("expired-token"),
      expiresAt: new Date(Date.now() - 60_000),
    });

    RefreshToken.findOne = (async () =>
      expired) as unknown as typeof RefreshToken.findOne;

    const { status, body } = await postAuth("/api/auth/refresh", {
      refreshToken: "expired-token",
    });

    assert.equal(status, 401);
    assert.equal(body.error, "Refresh token has expired");
  });

  it("rejects revoked refreshToken (token reuse) with HTTP 401", async () => {
    const revoked = new RefreshToken({
      userId: new mongoose.Types.ObjectId(),
      tokenHash: hashRefreshToken("revoked-token"),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(),
    });

    RefreshToken.findOne = (async () =>
      revoked) as unknown as typeof RefreshToken.findOne;

    const { status, body } = await postAuth("/api/auth/refresh", {
      refreshToken: "revoked-token",
    });

    assert.equal(status, 401);
    assert.equal(body.error, "Refresh token has been revoked");
  });

  it("rotates refreshToken and issues new access token on valid refresh", async () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const shopId = new mongoose.Types.ObjectId();
    const user = new User({
      name: "Owner",
      email: "owner@shopsmart.com",
      passwordHash: "hashed",
      role: UserRole.SHOP_OWNER,
      shopId,
      isActive: true,
    });

    const stored = new RefreshToken({
      userId: user._id,
      tokenHash: hashRefreshToken("valid-refresh-token"),
      expiresAt: new Date(Date.now() + 60_000),
    });
    stored.save = (async () => stored) as unknown as typeof stored.save;

    RefreshToken.findOne = (async () =>
      stored) as unknown as typeof RefreshToken.findOne;
    User.findById = (async () => user) as unknown as typeof User.findById;

    let newHash = "";
    RefreshToken.create = (async (doc: Record<string, unknown>) => {
      newHash = String(doc.tokenHash ?? "");
      return new RefreshToken(doc);
    }) as unknown as typeof RefreshToken.create;

    const { status, body } = await postAuth("/api/auth/refresh", {
      refreshToken: "valid-refresh-token",
    });

    assert.equal(status, 200);
    assert.ok(stored.revokedAt instanceof Date);
    assert.equal(typeof body.token, "string");
    assert.equal(typeof body.refreshToken, "string");
    assert.notEqual(body.refreshToken, "valid-refresh-token");
    assert.equal(newHash, hashRefreshToken(body.refreshToken as string));

    const decoded = jwt.verify(
      body.token as string,
      "test-jwt-secret"
    ) as jwt.JwtPayload;
    assert.equal(decoded.userId, user._id.toString());
    assert.equal(decoded.role, UserRole.SHOP_OWNER);
    assert.equal(decoded.shopId, shopId.toString());
  });
});

describe("POST /api/auth/logout", () => {
  const originalUpdateMany = RefreshToken.updateMany.bind(RefreshToken);
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    RefreshToken.updateMany = originalUpdateMany;
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it("rejects unauthenticated requests with HTTP 401", async () => {
    const { status, body } = await postAuth("/api/auth/logout", {});
    assert.equal(status, 401);
    assert.equal(body.error, "Authentication required");
  });

  it("revokes active refresh token on successful logout", async () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const userId = new mongoose.Types.ObjectId().toString();
    const accessToken = jwt.sign(
      { userId, role: UserRole.SHOP_OWNER },
      "test-jwt-secret",
      { expiresIn: "15m" }
    );

    let capturedFilter: Record<string, unknown> = {};
    RefreshToken.updateMany = (async (filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return { modifiedCount: 1 };
    }) as unknown as typeof RefreshToken.updateMany;

    const { status, body } = await postAuth(
      "/api/auth/logout",
      { refreshToken: "active-refresh-token" },
      { authorization: `Bearer ${accessToken}` }
    );

    assert.equal(status, 200);
    assert.equal(body.message, "Logged out successfully");
    assert.equal(capturedFilter.userId, userId);
    assert.equal(
      capturedFilter.tokenHash,
      hashRefreshToken("active-refresh-token")
    );
  });

  it("is idempotent on repeated logout when token is already revoked", async () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    const userId = new mongoose.Types.ObjectId().toString();
    const accessToken = jwt.sign(
      { userId, role: UserRole.CUSTOMER },
      "test-jwt-secret",
      { expiresIn: "15m" }
    );

    RefreshToken.updateMany = (async () => ({
      modifiedCount: 0,
    })) as unknown as typeof RefreshToken.updateMany;

    const { status, body } = await postAuth(
      "/api/auth/logout",
      {},
      { authorization: `Bearer ${accessToken}` }
    );

    assert.equal(status, 200);
    assert.equal(body.message, "Logged out successfully");
  });
});
