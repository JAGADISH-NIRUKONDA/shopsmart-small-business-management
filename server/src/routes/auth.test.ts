import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import express from "express";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { User, UserRole } from "../models/User.js";
import authRouter from "./auth.js";

interface JsonResponse {
  status: number;
  body: Record<string, unknown>;
}

async function postRegister(
  payload: Record<string, unknown>
): Promise<JsonResponse> {
  const app = express();
  app.use("/api/auth", authRouter);
  app.use(errorHandler);

  return new Promise<JsonResponse>((resolve, reject) => {
    let statusCode = 200;

    const req = {
      method: "POST",
      url: "/api/auth/register",
      originalUrl: "/api/auth/register",
      headers: { "content-type": "application/json" },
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
    const { status, body } = await postRegister({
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
    const { status, body } = await postRegister({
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

    const { status, body } = await postRegister({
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

    const { status, body } = await postRegister({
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
