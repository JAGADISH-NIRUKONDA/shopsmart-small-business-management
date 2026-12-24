import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { Employee, EmployeeRole } from "../models/Employee.js";
import { UserRole } from "../models/User.js";
import employeesRouter from "./employees.js";

const TEST_SECRET = "test-jwt-secret";
const originalFindOne = Employee.findOne;
const originalCreate = Employee.create;
const originalJwtSecret = process.env.JWT_SECRET;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/employees", employeesRouter);
  app.use(errorHandler);
  return app;
}

function makeToken(shopId: string) {
  return jwt.sign(
    {
      userId: new mongoose.Types.ObjectId().toString(),
      role: UserRole.SHOP_OWNER,
      shopId,
    },
    TEST_SECRET
  );
}

afterEach(() => {
  Employee.findOne = originalFindOne;
  Employee.create = originalCreate;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
});

describe("POST /api/employees", () => {
  it("requires authentication", async () => {
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Riya", email: "riya@shop.com" }),
      });
      assert.equal(res.status, 401);
    } finally {
      server.close();
    }
  });

  it("creates an employee with auto-generated code scoped to shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedData: Record<string, unknown> | undefined;

    Employee.findOne = (() => ({ lean: async () => null })) as unknown as typeof Employee.findOne;
    Employee.create = (async (data: Record<string, unknown>) => {
      capturedData = data;
      return { toJSON: () => ({ _id: "emp-1", ...data }) };
    }) as unknown as typeof Employee.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({
          name: "Riya Sharma",
          email: "Riya@Shop.com",
          role: EmployeeRole.ACCOUNTANT,
          salary: 40000,
        }),
      });
      assert.equal(res.status, 201);
      assert.equal(capturedData?.shopId, shopId);
      assert.equal(capturedData?.email, "riya@shop.com");
      assert.match(String(capturedData?.employeeCode ?? ""), /^EMP-[A-F0-9]{6}$/);
    } finally {
      server.close();
    }
  });

  it("rejects duplicate email or code with 409", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({
      lean: async () => ({ _id: "existing" }),
    })) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Riya", email: "riya@shop.com" }),
      });
      assert.equal(res.status, 409);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid email", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Riya", email: "invalid-email" }),
      });
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });
});
