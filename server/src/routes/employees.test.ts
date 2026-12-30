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
import { RefreshToken } from "../models/RefreshToken.js";
import { User, UserRole, type UserRoleType } from "../models/User.js";
import employeesRouter from "./employees.js";

const TEST_SECRET = "test-jwt-secret";
const originalFind = Employee.find;
const originalCountDocuments = Employee.countDocuments;
const originalAggregate = Employee.aggregate;
const originalFindOne = Employee.findOne;
const originalFindOneAndUpdate = Employee.findOneAndUpdate;
const originalCreate = Employee.create;
const originalAuditLogCreate = AuditLog.create;
const originalUserFindOneAndUpdate = User.findOneAndUpdate;
const originalRefreshTokenUpdateMany = RefreshToken.updateMany;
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
  Employee.aggregate = originalAggregate;
  Employee.findOne = originalFindOne;
  Employee.findOneAndUpdate = originalFindOneAndUpdate;
  Employee.create = originalCreate;
  AuditLog.create = originalAuditLogCreate;
  User.findOneAndUpdate = originalUserFindOneAndUpdate;
  RefreshToken.updateMany = originalRefreshTokenUpdateMany;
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
        isDeleted: { $ne: true },
        role: EmployeeRole.ACCOUNTANT,
        isActive: true,
      });
      assert.equal(body.employees.length, 1);
      assert.equal(body.pagination.total, 1);
    } finally {
      server.close();
    }
  });

  it("supports search, advanced filters, sorting, stats, and strips sensitive fields", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const targetShopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedSort: Record<string, number> | undefined;
    let capturedSkip: number | undefined;
    let capturedLimit: number | undefined;

    Employee.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: (sort: Record<string, number>) => {
          capturedSort = sort;
          return {
            skip: (skip: number) => {
              capturedSkip = skip;
              return {
                limit: (limit: number) => {
                  capturedLimit = limit;
                  return {
                    lean: async () => [
                      {
                        _id: "emp-10",
                        shopId: targetShopId,
                        employeeId: "EMP-010",
                        fullName: "Neha Verma",
                        email: "neha@shop.com",
                        department: EmployeeDepartment.SALES,
                        designation: "Sales Lead",
                        employmentType: EmploymentType.FULL_TIME,
                        status: EmployeeStatus.ACTIVE,
                        isActive: true,
                        basicSalary: 50000,
                        salary: 50000,
                        salaryFrequency: SalaryFrequency.MONTHLY,
                        emergencyContact: { name: "Emergency" },
                        address: { city: "Delhi" },
                        notes: "Internal note",
                        deletedBy: "admin-1",
                        __v: 0,
                      },
                    ],
                  };
                },
              };
            },
          };
        },
      };
    }) as unknown as typeof Employee.find;

    Employee.countDocuments = (async () => 25) as unknown as typeof Employee.countDocuments;
    Employee.aggregate = (async () => [
      {
        statusStats: [
          { _id: { status: EmployeeStatus.ACTIVE, isActive: true }, count: 20 },
          { _id: { status: EmployeeStatus.INACTIVE, isActive: false }, count: 3 },
          { _id: { status: EmployeeStatus.SUSPENDED, isActive: false }, count: 2 },
        ],
        departmentStats: [
          { _id: EmployeeDepartment.SALES, count: 15 },
          { _id: EmployeeDepartment.INVENTORY, count: 10 },
        ],
      },
    ]) as unknown as typeof Employee.aggregate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const query = new URLSearchParams({
        shopId: targetShopId,
        q: "neha+test",
        department: EmployeeDepartment.SALES,
        designation: "Sales Lead",
        employmentType: EmploymentType.FULL_TIME,
        status: EmployeeStatus.ACTIVE,
        minSalary: "30000",
        maxSalary: "70000",
        joinedFrom: "2025-01-01",
        joinedTo: "2025-12-31",
        sortBy: "salary",
        sortOrder: "asc",
        page: "2",
        limit: "10",
      });

      const res = await fetch(
        `http://127.0.0.1:${port}/api/employees?${query.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${makeToken(undefined, UserRole.SUPER_ADMIN)}`,
          },
        }
      );

      const body = (await res.json()) as {
        employees: Array<Record<string, unknown>>;
        pagination: {
          page: number;
          limit: number;
          total: number;
          totalPages: number;
          hasNextPage: boolean;
          hasPrevPage: boolean;
        };
        stats: {
          totalEmployees: number;
          activeCount: number;
          inactiveCount: number;
          statusBreakdown: Record<string, number>;
          departmentCounts: Array<{ department: string; count: number }>;
        };
      };

      assert.equal(res.status, 200);
      assert.equal(capturedFilter?.shopId, targetShopId);
      assert.deepEqual(capturedFilter?.isDeleted, { $ne: true });
      assert.equal(capturedFilter?.department, EmployeeDepartment.SALES);
      assert.equal(capturedFilter?.designation, "Sales Lead");
      assert.equal(capturedFilter?.employmentType, EmploymentType.FULL_TIME);
      assert.equal(capturedFilter?.status, EmployeeStatus.ACTIVE);
      assert.deepEqual(capturedFilter?.salary, { $gte: 30000, $lte: 70000 });
      assert.ok(Array.isArray(capturedFilter?.$or));
      assert.deepEqual(capturedSort, { salary: 1 });
      assert.equal(capturedSkip, 10);
      assert.equal(capturedLimit, 10);

      assert.equal(body.pagination.page, 2);
      assert.equal(body.pagination.limit, 10);
      assert.equal(body.pagination.total, 25);
      assert.equal(body.pagination.totalPages, 3);
      assert.equal(body.pagination.hasNextPage, true);
      assert.equal(body.pagination.hasPrevPage, true);

      assert.equal(body.stats.totalEmployees, 25);
      assert.equal(body.stats.activeCount, 20);
      assert.equal(body.stats.inactiveCount, 5);
      assert.equal(body.stats.statusBreakdown.SUSPENDED, 2);
      assert.deepEqual(body.stats.departmentCounts, [
        { department: EmployeeDepartment.SALES, count: 15 },
        { department: EmployeeDepartment.INVENTORY, count: 10 },
      ]);

      const returned = body.employees[0];
      assert.equal(returned.employeeId, "EMP-010");
      assert.equal("basicSalary" in returned, false);
      assert.equal("salary" in returned, false);
      assert.equal("emergencyContact" in returned, false);
      assert.equal("address" in returned, false);
      assert.equal("notes" in returned, false);
      assert.equal("deletedBy" in returned, false);
      assert.equal("__v" in returned, false);
    } finally {
      server.close();
    }
  });

  it("rejects invalid query params, excessive page size, invalid sortBy, and unsafe operators", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const badQueries = [
        "limit=101",
        "page=0",
        "sortBy=passwordHash",
        "minSalary=50000&maxSalary=10000",
        "joinedFrom=2025-12-31&joinedTo=2025-01-01",
        "department[$ne]=SALES",
        "status=UNKNOWN",
      ];

      for (const query of badQueries) {
        const res = await fetch(
          `http://127.0.0.1:${port}/api/employees?${query}`,
          { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
        );
        assert.equal(res.status, 400, `Expected 400 for query: ${query}`);
      }
    } finally {
      server.close();
    }
  });

  it("enforces role-based access and organization isolation on GET /api/employees", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const ownerShopId = new mongoose.Types.ObjectId().toString();
    const otherShopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/api/employees`);
      assert.equal(unauth.status, 401);

      const forbiddenRole = await fetch(`http://127.0.0.1:${port}/api/employees`, {
        headers: {
          Authorization: `Bearer ${makeToken(ownerShopId, UserRole.CASHIER)}`,
        },
      });
      assert.equal(forbiddenRole.status, 403);

      const crossOrg = await fetch(
        `http://127.0.0.1:${port}/api/employees?shopId=${otherShopId}`,
        {
          headers: {
            Authorization: `Bearer ${makeToken(ownerShopId, UserRole.SHOP_OWNER)}`,
          },
        }
      );
      assert.equal(crossOrg.status, 403);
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
      assert.deepEqual(capturedFilter, {
        _id: employeeId,
        shopId,
        isDeleted: { $ne: true },
      });
      assert.equal(body.employee._id, employeeId);
    } finally {
      server.close();
    }
  });

  it("returns enriched employee details, populated manager, duration, completeness, and salary summary for authorized roles", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    const managerId = new mongoose.Types.ObjectId().toString();
    const linkedUserId = new mongoose.Types.ObjectId().toString();
    const populateCalls: Array<Record<string, unknown>> = [];

    const twoYearsAgo = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);

    Employee.findOne = (() => {
      const chain = {
        populate: (opts: Record<string, unknown>) => {
          populateCalls.push(opts);
          return chain;
        },
        lean: async () => ({
          _id: employeeId,
          shopId,
          employeeId: "EMP-501",
          fullName: "Kiran Rao",
          name: "Kiran Rao",
          email: "kiran@shop.com",
          phone: "+91 9999988888",
          department: EmployeeDepartment.FINANCE,
          designation: "Finance Lead",
          role: EmployeeRole.ACCOUNTANT,
          employmentType: EmploymentType.FULL_TIME,
          status: EmployeeStatus.ACTIVE,
          isActive: true,
          joiningDate: twoYearsAgo,
          basicSalary: 60000,
          salary: 60000,
          salaryFrequency: SalaryFrequency.MONTHLY,
          reportingManager: {
            _id: managerId,
            employeeId: "EMP-001",
            fullName: "Anita Boss",
            email: "anita@shop.com",
            designation: "Director",
            department: EmployeeDepartment.MANAGEMENT,
            role: EmployeeRole.MANAGER,
            status: EmployeeStatus.ACTIVE,
            isActive: true,
            basicSalary: 150000,
            notes: "Manager private note",
          },
          userId: {
            _id: linkedUserId,
            isActive: true,
            isEmailVerified: true,
          },
          emergencyContact: { name: "Ravi Rao", phone: "+91 9999977777" },
          address: { street: "10 Park St", city: "Pune" },
          skills: ["Accounting", "GST"],
          qualifications: [{ title: "M.Com", year: 2018 }],
          notes: "Sensitive HR note",
          deletedBy: "admin-id",
          __v: 0,
        }),
      };
      return chain;
    }) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const ownerRes = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          headers: {
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER)}`,
          },
        }
      );
      const ownerBody = (await ownerRes.json()) as {
        employee: Record<string, unknown>;
        departmentDetails: { department: string; designation: string };
        employmentSummary: {
          salary?: {
            basicSalary: number;
            salaryFrequency: string;
            estimatedAnnualSalary: number;
          };
        };
        reportingManager: Record<string, unknown>;
        serviceDuration: { hasJoined: boolean; totalDays: number };
        profileCompleteness: { percentage: number };
        skillsAndQualifications: {
          skillCount: number;
          qualificationCount: number;
        };
        accountStatus: {
          hasLinkedUserAccount: boolean;
          isUserAccountActive: boolean;
          isEmailVerified: boolean;
        };
      };

      assert.equal(ownerRes.status, 200);
      assert.equal(populateCalls.length, 2);
      assert.equal(populateCalls[0].path, "reportingManager");
      assert.equal(ownerBody.departmentDetails.department, EmployeeDepartment.FINANCE);
      assert.equal(ownerBody.departmentDetails.designation, "Finance Lead");
      assert.equal(ownerBody.employmentSummary.salary?.basicSalary, 60000);
      assert.equal(ownerBody.employmentSummary.salary?.estimatedAnnualSalary, 720000);
      assert.equal(ownerBody.reportingManager.fullName, "Anita Boss");
      assert.equal("basicSalary" in ownerBody.reportingManager, false);
      assert.equal("notes" in ownerBody.reportingManager, false);
      assert.equal(ownerBody.serviceDuration.hasJoined, true);
      assert.ok(ownerBody.serviceDuration.totalDays >= 399);
      assert.equal(ownerBody.profileCompleteness.percentage, 100);
      assert.equal(ownerBody.skillsAndQualifications.skillCount, 2);
      assert.equal(ownerBody.skillsAndQualifications.qualificationCount, 1);
      assert.equal(ownerBody.accountStatus.hasLinkedUserAccount, true);
      assert.equal(ownerBody.accountStatus.isUserAccountActive, true);
      assert.equal(ownerBody.accountStatus.isEmailVerified, true);
      assert.equal("notes" in ownerBody.employee, false);
      assert.equal("deletedBy" in ownerBody.employee, false);
      assert.equal("basicSalary" in ownerBody.employee, false);

      // Non-salary role (SALES_MANAGER) can view details without salary summary
      const managerRes = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          headers: {
            Authorization: `Bearer ${makeToken(shopId, UserRole.SALES_MANAGER)}`,
          },
        }
      );
      const managerBody = (await managerRes.json()) as {
        employmentSummary: { salary?: unknown };
      };
      assert.equal(managerRes.status, 200);
      assert.equal("salary" in managerBody.employmentSummary, false);
    } finally {
      server.close();
    }
  });

  it("returns 404 for soft-deleted employees and 401/403 for unauthorized or cross-org access", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const otherShopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        name: "Deleted Employee",
        isDeleted: true,
      }),
    })) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const unauth = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`
      );
      assert.equal(unauth.status, 401);

      const forbiddenRole = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          headers: {
            Authorization: `Bearer ${makeToken(shopId, UserRole.CUSTOMER)}`,
          },
        }
      );
      assert.equal(forbiddenRole.status, 403);

      const crossOrg = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}?shopId=${otherShopId}`,
        {
          headers: {
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER)}`,
          },
        }
      );
      assert.equal(crossOrg.status, 403);

      const softDeleted = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          headers: {
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER)}`,
          },
        }
      );
      assert.equal(softDeleted.status, 404);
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
  it("updates an employee scoped to shop, tracks field changes, and logs audit history", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    const actorId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedUpdate: Record<string, unknown> | undefined;
    let capturedAudit: Record<string, unknown> | undefined;

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        employeeId: "EMP-100",
        fullName: "Riya Sharma",
        name: "Riya Sharma",
        email: "riya@shop.com",
        designation: "Accountant",
        basicSalary: 40000,
        salary: 40000,
      }),
    })) as unknown as typeof Employee.findOne;

    Employee.findOneAndUpdate = ((
      filter: Record<string, unknown>,
      update: Record<string, unknown>
    ) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return {
        lean: async () => ({
          _id: employeeId,
          shopId,
          employeeId: "EMP-100",
          fullName: "Riya Sharma",
          designation: "Lead Accountant",
          basicSalary: 55000,
          salary: 55000,
        }),
      };
    }) as unknown as typeof Employee.findOneAndUpdate;

    AuditLog.create = (async (entry: Record<string, unknown>) => {
      capturedAudit = entry;
      return entry;
    }) as unknown as typeof AuditLog.create;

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
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER, actorId)}`,
          },
          body: JSON.stringify({ designation: "Lead Accountant", salary: 55000 }),
        }
      );

      const body = (await res.json()) as {
        message: string;
        employee: Record<string, unknown>;
        changes: Array<{ field: string; previousValue: unknown; newValue: unknown }>;
        updatedAt: string;
        updatedBy: string;
      };

      assert.equal(res.status, 200);
      assert.equal(body.message, "Employee updated successfully");
      assert.deepEqual(capturedFilter, {
        _id: employeeId,
        shopId,
        isDeleted: { $ne: true },
      });
      const setPayload = (capturedUpdate as { $set: Record<string, unknown> }).$set;
      assert.equal(setPayload.designation, "Lead Accountant");
      assert.equal(setPayload.basicSalary, 55000);
      assert.equal(setPayload.salary, 55000);
      assert.ok(setPayload.updatedAt instanceof Date);
      assert.equal(body.updatedBy, actorId);
      assert.equal(body.changes.length, 2);
      assert.deepEqual(body.changes[0], {
        field: "designation",
        previousValue: "Accountant",
        newValue: "Lead Accountant",
      });
      assert.deepEqual(body.changes[1], {
        field: "basicSalary",
        previousValue: 40000,
        newValue: 55000,
      });
      assert.equal(capturedAudit?.action, "EMPLOYEE_UPDATED");
      assert.equal(capturedAudit?.resourceId, employeeId);
      assert.equal(String(capturedAudit?.actor), actorId);
    } finally {
      server.close();
    }
  });

  it("rejects empty update payload with 400 and returns 404 when missing", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({ lean: async () => null })) as unknown as typeof Employee.findOne;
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

      const badId = await fetch(
        `http://127.0.0.1:${port}/api/employees/not-an-id`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ phone: "9876543210" }),
        }
      );
      assert.equal(badId.status, 400);
    } finally {
      server.close();
    }
  });

  it("rejects modification of protected fields including status, role, employeeId, and shopId", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      for (const payload of [
        { status: EmployeeStatus.RESIGNED },
        { isActive: false },
        { role: EmployeeRole.MANAGER },
        { employeeId: "EMP-999" },
        { shopId: new mongoose.Types.ObjectId().toString() },
        { isDeleted: true },
      ]) {
        const res = await fetch(
          `http://127.0.0.1:${port}/api/employees/${employeeId}`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${makeToken(shopId)}`,
            },
            body: JSON.stringify(payload),
          }
        );
        assert.equal(res.status, 400);
      }
    } finally {
      server.close();
    }
  });

  it("enforces role-based permissions for salary updates, organization isolation, and unauthorized roles", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const otherShopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        employeeId: "EMP-200",
        fullName: "Neha",
        email: "neha@shop.com",
      }),
    })) as unknown as typeof Employee.findOne;

    Employee.findOneAndUpdate = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        employeeId: "EMP-200",
        fullName: "Neha",
        department: EmployeeDepartment.SALES,
      }),
    })) as unknown as typeof Employee.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const salaryDenied = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, UserRole.SALES_MANAGER)}`,
          },
          body: JSON.stringify({ basicSalary: 90000 }),
        }
      );
      assert.equal(salaryDenied.status, 403);

      const nonSalaryAllowed = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, UserRole.SALES_MANAGER)}`,
          },
          body: JSON.stringify({ department: EmployeeDepartment.SALES }),
        }
      );
      assert.equal(nonSalaryAllowed.status, 200);

      const forbiddenRole = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, UserRole.CASHIER)}`,
          },
          body: JSON.stringify({ phone: "+91 9876543210" }),
        }
      );
      assert.equal(forbiddenRole.status, 403);

      const crossOrg = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}?shopId=${otherShopId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER)}`,
          },
          body: JSON.stringify({ phone: "+91 9876543210" }),
        }
      );
      assert.equal(crossOrg.status, 403);
    } finally {
      server.close();
    }
  });

  it("prevents duplicate emails and circular reporting managers on update", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    const managerA = new mongoose.Types.ObjectId().toString();
    const managerB = new mongoose.Types.ObjectId().toString();

    Employee.findOne = ((filter: Record<string, unknown>) => ({
      lean: async () => {
        if (filter.email === "taken@shop.com") {
          return { _id: "other-emp", email: "taken@shop.com" };
        }
        if (filter._id === employeeId) {
          return {
            _id: employeeId,
            shopId,
            email: "current@shop.com",
          };
        }
        if (filter._id === managerA) {
          return {
            _id: managerA,
            shopId,
            status: EmployeeStatus.ACTIVE,
            isActive: true,
            reportingManager: managerB,
          };
        }
        if (filter._id === managerB) {
          return {
            _id: managerB,
            shopId,
            status: EmployeeStatus.ACTIVE,
            isActive: true,
            reportingManager: employeeId,
          };
        }
        return null;
      },
    })) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const duplicateEmail = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ email: "Taken@Shop.com" }),
        }
      );
      assert.equal(duplicateEmail.status, 409);

      const circularManager = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ reportingManager: managerA }),
        }
      );
      const circularBody = (await circularManager.json()) as { error: string };
      assert.equal(circularManager.status, 400);
      assert.match(circularBody.error, /circular/i);
    } finally {
      server.close();
    }
  });
});

describe("PATCH /api/employees/:id/status", () => {
  it("activates and deactivates an employee, syncs linked user, and records lifecycle history", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    const linkedUserId = new mongoose.Types.ObjectId().toString();
    const actorId = new mongoose.Types.ObjectId().toString();

    let currentStatus: string = EmployeeStatus.ACTIVE;
    let currentIsActive = true;
    const storedHistory: Array<Record<string, unknown>> = [];
    const userUpdates: Array<Record<string, unknown>> = [];
    let revokedTokenCount = 0;

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        userId: linkedUserId,
        employeeId: "EMP-300",
        status: currentStatus,
        isActive: currentIsActive,
        joiningDate: new Date("2024-01-01T00:00:00.000Z"),
        basicSalary: 50000,
        statusHistory: [...storedHistory],
      }),
    })) as unknown as typeof Employee.findOne;

    Employee.findOneAndUpdate = ((
      _filter: Record<string, unknown>,
      update: {
        $set: Record<string, unknown>;
        $push: { statusHistory: Record<string, unknown> };
      }
    ) => {
      currentStatus = String(update.$set.status);
      currentIsActive = Boolean(update.$set.isActive);
      storedHistory.push(update.$push.statusHistory);
      return {
        lean: async () => ({
          _id: employeeId,
          shopId,
          userId: linkedUserId,
          employeeId: "EMP-300",
          status: currentStatus,
          isActive: currentIsActive,
          basicSalary: 50000,
          statusChangedAt: update.$set.statusChangedAt,
          statusChangedBy: update.$set.statusChangedBy,
          statusReason: update.$set.statusReason,
          statusHistory: [...storedHistory],
        }),
      };
    }) as unknown as typeof Employee.findOneAndUpdate;

    User.findOneAndUpdate = ((
      _filter: Record<string, unknown>,
      update: { $set: Record<string, unknown> }
    ) => {
      userUpdates.push(update.$set);
      return {
        lean: async () => ({
          _id: linkedUserId,
          isActive: update.$set.isActive,
        }),
      };
    }) as unknown as typeof User.findOneAndUpdate;

    RefreshToken.updateMany = (async () => {
      revokedTokenCount += 1;
      return { modifiedCount: 1 };
    }) as unknown as typeof RefreshToken.updateMany;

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
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER, actorId)}`,
          },
          body: JSON.stringify({
            isActive: false,
            reason: "Extended leave of absence",
          }),
        }
      );
      const deactBody = (await deactivate.json()) as {
        message: string;
        employee: { status: string; isActive: boolean };
        statusChange: { previousStatus: string; newStatus: string; reason: string };
        statusHistory: Array<{ newStatus: string }>;
        lifecycleSummary: {
          deactivationCount: number;
          allowedNextStatuses: string[];
        };
        syncedUser: boolean;
      };
      assert.equal(deactivate.status, 200);
      assert.equal(deactBody.message, "Employee deactivated");
      assert.equal(deactBody.employee.status, EmployeeStatus.INACTIVE);
      assert.equal(deactBody.employee.isActive, false);
      assert.equal(deactBody.statusChange.previousStatus, EmployeeStatus.ACTIVE);
      assert.equal(deactBody.statusChange.reason, "Extended leave of absence");
      assert.equal(deactBody.lifecycleSummary.deactivationCount, 1);
      assert.equal(deactBody.syncedUser, true);
      assert.equal(revokedTokenCount, 1);
      assert.deepEqual(userUpdates[0], { isActive: false });
      assert.equal("basicSalary" in deactBody.employee, false);

      const reactivate = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER, actorId)}`,
          },
          body: JSON.stringify({
            status: EmployeeStatus.ACTIVE,
            reason: "Returned from leave",
          }),
        }
      );
      const reactBody = (await reactivate.json()) as {
        message: string;
        employee: { status: string; isActive: boolean };
        lifecycleSummary: { reactivationCount: number; totalTransitions: number };
      };
      assert.equal(reactivate.status, 200);
      assert.equal(reactBody.message, "Employee reactivated");
      assert.equal(reactBody.employee.status, EmployeeStatus.ACTIVE);
      assert.equal(reactBody.employee.isActive, true);
      assert.equal(reactBody.lifecycleSummary.reactivationCount, 1);
      assert.equal(reactBody.lifecycleSummary.totalTransitions, 2);
      assert.deepEqual(userUpdates[1], { isActive: true });
    } finally {
      server.close();
    }
  });

  it("handles suspension, reactivation, and resignation while preserving financial records", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    let currentStatus: string = EmployeeStatus.ACTIVE;

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        employeeId: "EMP-301",
        status: currentStatus,
        isActive: currentStatus === EmployeeStatus.ACTIVE,
        basicSalary: 75000,
        salary: 75000,
        statusHistory: [],
      }),
    })) as unknown as typeof Employee.findOne;

    Employee.findOneAndUpdate = ((
      _filter: Record<string, unknown>,
      update: { $set: Record<string, unknown> }
    ) => {
      currentStatus = String(update.$set.status);
      return {
        lean: async () => ({
          _id: employeeId,
          shopId,
          employeeId: "EMP-301",
          status: currentStatus,
          isActive: Boolean(update.$set.isActive),
          resignedAt: update.$set.resignedAt ?? null,
          basicSalary: 75000,
          salary: 75000,
        }),
      };
    }) as unknown as typeof Employee.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const suspend = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({
            status: EmployeeStatus.SUSPENDED,
            reason: "Policy compliance investigation",
          }),
        }
      );
      const suspendBody = (await suspend.json()) as {
        message: string;
        employee: { status: string; isActive: boolean };
      };
      assert.equal(suspend.status, 200);
      assert.equal(suspendBody.message, "Employee suspended");
      assert.equal(suspendBody.employee.status, EmployeeStatus.SUSPENDED);
      assert.equal(suspendBody.employee.isActive, false);

      const resign = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({
            status: EmployeeStatus.RESIGNED,
            reason: "Personal relocation",
            effectiveDate: "2026-01-15",
          }),
        }
      );
      const resignBody = (await resign.json()) as {
        message: string;
        employee: { status: string; resignedAt: string | null };
        lifecycleSummary: { isResigned: boolean; allowedNextStatuses: string[] };
      };
      assert.equal(resign.status, 200);
      assert.equal(resignBody.message, "Employee marked as resigned");
      assert.equal(resignBody.employee.status, EmployeeStatus.RESIGNED);
      assert.ok(resignBody.employee.resignedAt);
      assert.equal(resignBody.lifecycleSummary.isResigned, true);
      assert.deepEqual(resignBody.lifecycleSummary.allowedNextStatuses, []);

      // Transitioning out of RESIGNED must be rejected
      const afterResign = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ status: EmployeeStatus.ACTIVE }),
        }
      );
      assert.equal(afterResign.status, 400);
    } finally {
      server.close();
    }
  });

  it("rejects missing reason for deactivation/suspension, invalid/duplicate transitions, and unauthorized callers", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const otherShopId = new mongoose.Types.ObjectId().toString();
    const employeeId = new mongoose.Types.ObjectId().toString();
    let mockStatus: string = EmployeeStatus.INACTIVE;

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: employeeId,
        shopId,
        status: mockStatus,
        isActive: false,
      }),
    })) as unknown as typeof Employee.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const missingReasonDeact = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ status: EmployeeStatus.INACTIVE }),
        }
      );
      assert.equal(missingReasonDeact.status, 400);

      const missingReasonSuspend = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ status: EmployeeStatus.SUSPENDED, reason: "  " }),
        }
      );
      assert.equal(missingReasonSuspend.status, 400);

      const duplicateTransition = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({
            status: EmployeeStatus.INACTIVE,
            reason: "Duplicate check",
          }),
        }
      );
      assert.equal(duplicateTransition.status, 400);

      const invalidTransition = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({
            status: EmployeeStatus.SUSPENDED,
            reason: "Cannot suspend inactive employee",
          }),
        }
      );
      assert.equal(invalidTransition.status, 400);

      const forbiddenRole = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, UserRole.SALES_MANAGER)}`,
          },
          body: JSON.stringify({ status: EmployeeStatus.ACTIVE }),
        }
      );
      assert.equal(forbiddenRole.status, 403);

      const crossOrg = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status?shopId=${otherShopId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId, UserRole.SHOP_OWNER)}`,
          },
          body: JSON.stringify({ status: EmployeeStatus.ACTIVE }),
        }
      );
      assert.equal(crossOrg.status, 403);

      mockStatus = EmployeeStatus.ACTIVE;
      const conflictFlags = await fetch(
        `http://127.0.0.1:${port}/api/employees/${employeeId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({
            status: EmployeeStatus.RESIGNED,
            isActive: true,
          }),
        }
      );
      assert.equal(conflictFlags.status, 400);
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
