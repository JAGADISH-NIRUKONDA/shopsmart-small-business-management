import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  Employee,
  EmployeeDepartment,
  EmployeeRole,
  EmployeeStatus,
  EmploymentType,
  SalaryFrequency,
} from "../models/Employee.js";
import { User, UserRole, type UserRoleType } from "../models/User.js";
import employeesRouter from "./employees.js";

const TEST_SECRET = "test-jwt-secret";
const originalFind = Employee.find;
const originalCountDocuments = Employee.countDocuments;
const originalFindOne = Employee.findOne;
const originalFindOneAndUpdate = Employee.findOneAndUpdate;
const originalCreate = Employee.create;
const originalAuditLogCreate = AuditLog.create;
const originalUserFindOneAndUpdate = User.findOneAndUpdate;
const originalJwtSecret = process.env.JWT_SECRET;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/employees", employeesRouter);
  app.use(errorHandler);
  return app;
}

function makeToken(
  shopId?: string,
  role: UserRoleType = UserRole.SHOP_OWNER,
  userId = new mongoose.Types.ObjectId().toString()
) {
  return jwt.sign(
    {
      userId,
      role,
      ...(shopId ? { shopId } : {}),
    },
    TEST_SECRET
  );
}

afterEach(() => {
  Employee.find = originalFind;
  Employee.countDocuments = originalCountDocuments;
  Employee.findOne = originalFindOne;
  Employee.findOneAndUpdate = originalFindOneAndUpdate;
  Employee.create = originalCreate;
  AuditLog.create = originalAuditLogCreate;
  User.findOneAndUpdate = originalUserFindOneAndUpdate;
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

  it("rejects unauthorized roles with 403", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      for (const role of [UserRole.CASHIER, UserRole.EMPLOYEE, UserRole.CUSTOMER]) {
        const res = await fetch(`http://127.0.0.1:${port}/api/employees`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, role)}`,
          },
          body: JSON.stringify({ fullName: "Riya", email: "riya@shop.com" }),
        });
        assert.equal(res.status, 403);
      }
    } finally {
      server.close();
    }
  });

  it("enforces organization isolation when non-SUPER_ADMIN overrides shopId", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const ownerShopId = new mongoose.Types.ObjectId().toString();
    const otherShopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(ownerShopId, UserRole.SHOP_OWNER)}`,
        },
        body: JSON.stringify({
          shopId: otherShopId,
          fullName: "Riya Sharma",
          email: "riya@shop.com",
        }),
      });
      assert.equal(res.status, 403);
    } finally {
      server.close();
    }
  });

  it("creates full employee with reportingManager, default ACTIVE status, and audit log", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const targetShopId = new mongoose.Types.ObjectId().toString();
    const actorUserId = new mongoose.Types.ObjectId().toString();
    const managerId = new mongoose.Types.ObjectId().toString();
    let capturedEmployee: Record<string, unknown> | undefined;
    let capturedAudit: Record<string, unknown> | undefined;

    Employee.findOne = ((filter: Record<string, unknown>) => ({
      lean: async () => {
        if (filter._id === managerId) {
          return {
            _id: managerId,
            shopId: targetShopId,
            status: EmployeeStatus.ACTIVE,
            isActive: true,
          };
        }
        return null;
      },
    })) as unknown as typeof Employee.findOne;

    Employee.create = (async (data: Record<string, unknown>) => {
      capturedEmployee = data;
      return {
        toJSON: () => ({
          _id: "emp-new-1",
          shopId: data.shopId,
          employeeId: data.employeeId,
          employeeCode: data.employeeCode,
          fullName: data.fullName,
          name: data.name,
          email: data.email,
          department: data.department,
          designation: data.designation,
          role: data.role,
          employmentType: data.employmentType,
          status: data.status,
          isActive: data.isActive,
        }),
      };
    }) as unknown as typeof Employee.create;

    AuditLog.create = (async (entry: Record<string, unknown>) => {
      capturedAudit = entry;
      return entry;
    }) as unknown as typeof AuditLog.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(undefined, UserRole.SUPER_ADMIN, actorUserId)}`,
        },
        body: JSON.stringify({
          shopId: targetShopId,
          fullName: "  Aarav Patel  ",
          email: "  Aarav@Shop.com ",
          phone: "+91 9876543210",
          department: EmployeeDepartment.SALES,
          designation: "Lead Sales Executive",
          role: EmployeeRole.SALES_MANAGER,
          employmentType: EmploymentType.FULL_TIME,
          basicSalary: 55000,
          salaryFrequency: SalaryFrequency.MONTHLY,
          joiningDate: "2025-02-01",
          reportingManager: managerId,
          skills: ["POS", "pos", "CRM"],
        }),
      });

      const body = (await res.json()) as {
        message: string;
        employee: Record<string, unknown>;
      };

      assert.equal(res.status, 201);
      assert.equal(body.message, "Employee created successfully");
      assert.equal(capturedEmployee?.shopId, targetShopId);
      assert.equal(capturedEmployee?.status, EmployeeStatus.ACTIVE);
      assert.equal(capturedEmployee?.isActive, true);
      assert.equal(capturedEmployee?.basicSalary, 55000);
      assert.deepEqual(capturedEmployee?.skills, ["POS", "CRM"]);
      assert.equal(capturedAudit?.action, "EMPLOYEE_CREATED");
      assert.equal(capturedAudit?.resource, "Employee");
      assert.equal(capturedAudit?.resourceId, "emp-new-1");
      assert.equal(String(capturedAudit?.actor), actorUserId);
    } finally {
      server.close();
    }
  });

  it("handles MongoDB E11000 duplicate-key errors safely with 409", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({ lean: async () => null })) as unknown as typeof Employee.findOne;
    Employee.create = (async () => {
      throw { code: 11000, keyPattern: { email: 1 } };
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
          fullName: "Race Condition",
          email: "race@shop.com",
        }),
      });
      const body = (await res.json()) as { error: string };
      assert.equal(res.status, 409);
      assert.match(body.error, /email/i);
    } finally {
      server.close();
    }
  });

  it("rejects invalid salary, joiningDate, department, and reportingManager with 400", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const missingManagerId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({ lean: async () => null })) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const badInput = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({
          fullName: "Invalid Inputs",
          email: "valid@shop.com",
          basicSalary: -500,
          joiningDate: "not-a-date",
          department: "A",
        }),
      });
      const badBody = (await badInput.json()) as {
        error: string;
        details: Array<{ path: string }>;
      };
      assert.equal(badInput.status, 400);
      assert.equal(badBody.error, "Validation failed");
      assert.ok(badBody.details.some((d) => d.path === "basicSalary"));
      assert.ok(badBody.details.some((d) => d.path === "joiningDate"));
      assert.ok(badBody.details.some((d) => d.path === "department"));

      const badManager = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({
          fullName: "Valid Name",
          email: "valid@shop.com",
          reportingManager: missingManagerId,
        }),
      });
      assert.equal(badManager.status, 400);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/employees", () => {
  it("lists employees with filters and pagination scoped to shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Employee.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: async () => [
                { _id: "emp-1", name: "Riya", role: EmployeeRole.ACCOUNTANT },
              ],
            }),
          }),
        }),
      };
    }) as unknown as typeof Employee.find;

    Employee.countDocuments = (async () => 1) as unknown as typeof Employee.countDocuments;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/employees?role=ACCOUNTANT&isActive=true&page=1&limit=10`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as {
        employees: Array<Record<string, unknown>>;
        pagination: { total: number };
      };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, {
        shopId,
        role: EmployeeRole.ACCOUNTANT,
        isActive: true,
      });
      assert.equal(body.employees.length, 1);
      assert.equal(body.pagination.total, 1);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/employees/:id", () => {
  it("returns employee details scoped to shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Employee.findOne = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        lean: async () => ({ _id: employeeId, shopId, name: "Riya" }),
      };
    }) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as { employee: Record<string, unknown> };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, { _id: employeeId, shopId });
      assert.equal(body.employee._id, employeeId);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid id and 404 when missing", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const missingId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({ lean: async () => null })) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const bad = await fetch(
        `http://127.0.0.1:${port}/api/employees/invalid-id`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      assert.equal(bad.status, 400);

      const missing = await fetch(
        `http://127.0.0.1:${port}/api/employees/${missingId}`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      assert.equal(missing.status, 404);
    } finally {
      server.close();
    }
  });
});

describe("PATCH /api/employees/:id", () => {
  it("updates an employee scoped to shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedUpdate: Record<string, unknown> | undefined;

    Employee.findOneAndUpdate = ((
      filter: Record<string, unknown>,
      update: Record<string, unknown>
    ) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return {
        lean: async () => ({ _id: employeeId, shopId, designation: "Lead Accountant" }),
      };
    }) as unknown as typeof Employee.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ designation: "Lead Accountant", salary: 55000 }),
        }
      );
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, { _id: employeeId, shopId });
      assert.deepEqual(capturedUpdate, {
        $set: { designation: "Lead Accountant", salary: 55000 },
      });
    } finally {
      server.close();
    }
  });

  it("rejects empty update payload with 400 and returns 404 when missing", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();

    Employee.findOneAndUpdate = (() => ({ lean: async () => null })) as unknown as typeof Employee.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const empty = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({}),
        }
      );
      assert.equal(empty.status, 400);

      const missing = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ phone: "9876543210" }),
        }
      );
      assert.equal(missing.status, 404);
    } finally {
      server.close();
    }
  });
});

describe("PATCH /api/employees/:id/status", () => {
  it("activates and deactivates an employee", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();

    Employee.findOneAndUpdate = ((
      _filter: Record<string, unknown>,
      update: { $set: { isActive: boolean } }
    ) => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        isActive: update.$set.isActive,
      }),
    })) as unknown as typeof Employee.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const deactivate = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ isActive: false }),
        }
      );
      const deactBody = (await deactivate.json()) as {
        message: string;
        employee: { isActive: boolean };
      };
      assert.equal(deactivate.status, 200);
      assert.equal(deactBody.message, "Employee deactivated");
      assert.equal(deactBody.employee.isActive, false);

      const activate = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ isActive: true }),
        }
      );
      const actBody = (await activate.json()) as {
        message: string;
        employee: { isActive: boolean };
      };
      assert.equal(activate.status, 200);
      assert.equal(actBody.message, "Employee activated");
      assert.equal(actBody.employee.isActive, true);
    } finally {
      server.close();
    }
  });
});

describe("PATCH /api/employees/:id/role", () => {
  it("updates employee role and syncs linked user account", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    const userId = new mongoose.Types.ObjectId().toString();
    let capturedUserUpdate: Record<string, unknown> | undefined;

    Employee.findOneAndUpdate = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        userId,
        role: EmployeeRole.PURCHASE_MANAGER,
      }),
    })) as unknown as typeof Employee.findOneAndUpdate;

    User.findOneAndUpdate = ((
      _filter: Record<string, unknown>,
      update: Record<string, unknown>
    ) => {
      capturedUserUpdate = update;
      return {
        lean: async () => ({ _id: userId, shopId, role: EmployeeRole.PURCHASE_MANAGER }),
      };
    }) as unknown as typeof User.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/role`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ role: EmployeeRole.PURCHASE_MANAGER }),
        }
      );
      const body = (await res.json()) as {
        syncedUser: boolean;
        employee: { role: string };
      };
      assert.equal(res.status, 200);
      assert.equal(body.employee.role, EmployeeRole.PURCHASE_MANAGER);
      assert.equal(body.syncedUser, true);
      assert.deepEqual(capturedUserUpdate, {
        $set: { role: EmployeeRole.PURCHASE_MANAGER },
      });
    } finally {
      server.close();
    }
  });
});
