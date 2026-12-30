import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import mongoose from "mongoose";
import { AuditLog } from "../models/AuditLog.js";
import {
  Employee,
  EmployeeRole,
  EmployeeStatus,
} from "../models/Employee.js";
import { UserRole } from "../models/User.js";
import {
  EmployeeServiceError,
  createEmployee,
  generateUniqueEmployeeId,
  getDuplicateKeyMessage,
} from "./employeeService.js";

const originalFindOne = Employee.findOne;
const originalCreate = Employee.create;
const originalAuditLogCreate = AuditLog.create;

afterEach(() => {
  Employee.findOne = originalFindOne;
  Employee.create = originalCreate;
  AuditLog.create = originalAuditLogCreate;
});

describe("employeeService", () => {
  it("retries automatic employee ID generation when a collision occurs", async () => {
    const shopId = new mongoose.Types.ObjectId().toString();
    let calls = 0;

    Employee.findOne = (() => ({
      setOptions: () => undefined,
      lean: async () => {
        calls += 1;
        return calls === 1 ? { _id: "collision" } : null;
      },
    })) as unknown as typeof Employee.findOne;

    const generated = await generateUniqueEmployeeId(shopId);
    assert.equal(calls, 2);
    assert.match(generated, /^EMP-[A-F0-9]{6}$/);
  });

  it("rejects inactive reporting managers", async () => {
    const shopId = new mongoose.Types.ObjectId().toString();
    const managerId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: managerId,
        shopId,
        status: EmployeeStatus.RESIGNED,
        isActive: false,
      }),
    })) as unknown as typeof Employee.findOne;

    await assert.rejects(
      () =>
        createEmployee(
          {
            fullName: "Neha Verma",
            email: "neha@shop.com",
            reportingManager: managerId,
          },
          {
            userId: new mongoose.Types.ObjectId().toString(),
            role: UserRole.SHOP_OWNER,
            shopId,
          }
        ),
      (err: unknown) =>
        err instanceof EmployeeServiceError &&
        err.statusCode === 400 &&
        /active employee/i.test(err.message)
    );
  });

  it("rejects duplicate employee IDs with 409", async () => {
    const shopId = new mongoose.Types.ObjectId().toString();

    Employee.findOne = (() => ({
      lean: async () => ({
        _id: "existing-id",
        employeeId: "EMP-777",
        employeeCode: "EMP-777",
      }),
    })) as unknown as typeof Employee.findOne;

    await assert.rejects(
      () =>
        createEmployee(
          {
            employeeId: "emp-777",
            fullName: "Karan Singh",
            email: "karan@shop.com",
          },
          {
            userId: new mongoose.Types.ObjectId().toString(),
            role: UserRole.SHOP_OWNER,
            shopId,
          }
        ),
      (err: unknown) =>
        err instanceof EmployeeServiceError &&
        err.statusCode === 409 &&
        /employee ID/i.test(err.message)
    );
  });

  it("creates an employee, defaults status to ACTIVE, and writes an audit log", async () => {
    const shopId = new mongoose.Types.ObjectId().toString();
    const actorId = new mongoose.Types.ObjectId().toString();
    let auditPayload: Record<string, unknown> | undefined;

    Employee.findOne = (() => ({
      setOptions: () => undefined,
      lean: async () => null,
    })) as unknown as typeof Employee.findOne;

    Employee.create = (async (data: Record<string, unknown>) => ({
      toJSON: () => ({ _id: "emp-service-1", ...data }),
    })) as unknown as typeof Employee.create;

    AuditLog.create = (async (data: Record<string, unknown>) => {
      auditPayload = data;
      return data;
    }) as unknown as typeof AuditLog.create;

    const result = await createEmployee(
      {
        fullName: "  Priya Nair  ",
        email: "  PRIYA@SHOP.COM ",
        role: EmployeeRole.MANAGER,
        basicSalary: 70000,
      },
      {
        userId: actorId,
        role: UserRole.SHOP_OWNER,
        shopId,
      },
      {
        ipAddress: "127.0.0.1",
        userAgent: "node-test",
      }
    );

    assert.equal(result.employee.status, EmployeeStatus.ACTIVE);
    assert.equal(result.employee.isActive, true);
    assert.equal(result.employee.email, "priya@shop.com");
    assert.equal(auditPayload?.action, "EMPLOYEE_CREATED");
    assert.equal(auditPayload?.resource, "Employee");
    assert.equal(auditPayload?.ipAddress, "127.0.0.1");
  });

  it("formats duplicate-key messages accurately for email and employeeId", () => {
    assert.equal(
      getDuplicateKeyMessage({ code: 11000, keyPattern: { email: 1 } }),
      "Employee with this email already exists"
    );
    assert.equal(
      getDuplicateKeyMessage({ code: 11000, keyPattern: { employeeId: 1 } }),
      "Employee with this employee ID already exists"
    );
  });
});
