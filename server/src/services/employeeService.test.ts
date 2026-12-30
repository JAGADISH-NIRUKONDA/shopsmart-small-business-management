import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import mongoose from "mongoose";
import { AuditLog } from "../models/AuditLog.js";
import {
  Employee,
  EmployeeDepartment,
  EmployeeRole,
  EmployeeStatus,
  EmploymentType,
} from "../models/Employee.js";
import { UserRole } from "../models/User.js";
import {
  EmployeeServiceError,
  buildEmployeeListQuery,
  buildEmployeeSort,
  calculateProfileCompleteness,
  calculateServiceDuration,
  createEmployee,
  generateUniqueEmployeeId,
  getDuplicateKeyMessage,
  listEmployees,
  serializeEmployeeDetails,
} from "./employeeService.js";

const originalFind = Employee.find;
const originalCountDocuments = Employee.countDocuments;
const originalAggregate = Employee.aggregate;
const originalFindOne = Employee.findOne;
const originalCreate = Employee.create;
const originalAuditLogCreate = AuditLog.create;

afterEach(() => {
  Employee.find = originalFind;
  Employee.countDocuments = originalCountDocuments;
  Employee.aggregate = originalAggregate;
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

  it("builds reusable query filters, escapes regex search, and restricts sorting", () => {
    const shopId = new mongoose.Types.ObjectId().toString();
    const from = new Date("2025-01-01T00:00:00.000Z");
    const to = new Date("2025-06-30T23:59:59.999Z");

    const built = buildEmployeeListQuery(shopId, {
      q: "emp.001*",
      department: EmployeeDepartment.FINANCE,
      designation: "Senior Accountant",
      employmentType: EmploymentType.PART_TIME,
      status: EmployeeStatus.INACTIVE,
      minSalary: 20000,
      maxSalary: 80000,
      joinedFrom: from,
      joinedTo: to,
      sortBy: "joiningDate",
      sortOrder: "asc",
      page: 3,
      limit: 500,
    });

    assert.equal(built.filter.shopId, shopId);
    assert.deepEqual(built.filter.isDeleted, { $ne: true });
    assert.equal(built.filter.department, EmployeeDepartment.FINANCE);
    assert.equal(built.filter.designation, "Senior Accountant");
    assert.equal(built.filter.employmentType, EmploymentType.PART_TIME);
    assert.equal(built.filter.status, EmployeeStatus.INACTIVE);
    assert.deepEqual(built.filter.salary, { $gte: 20000, $lte: 80000 });
    assert.deepEqual(built.filter.joiningDate, { $gte: from, $lte: to });
    assert.equal(built.limit, 100);
    assert.equal(built.skip, 200);
    assert.deepEqual(built.sort, { joiningDate: 1 });
    assert.deepEqual(buildEmployeeSort("name", "desc"), { name: -1 });
    assert.deepEqual(buildEmployeeSort("salary", "asc"), { salary: 1 });
  });

  it("lists sanitized employees with stats via listEmployees", async () => {
    const shopId = new mongoose.Types.ObjectId().toString();

    Employee.find = (() => ({
      sort: () => ({
        skip: () => ({
          limit: () => ({
            lean: async () => [
              {
                _id: "e-1",
                employeeId: "EMP-1",
                fullName: "Riya",
                email: "riya@shop.com",
                basicSalary: 45000,
                address: { city: "Mumbai" },
              },
            ],
          }),
        }),
      }),
    })) as unknown as typeof Employee.find;
    Employee.countDocuments = (async () => 1) as unknown as typeof Employee.countDocuments;
    Employee.aggregate = (async () => [
      {
        statusStats: [
          { _id: { status: EmployeeStatus.ACTIVE, isActive: true }, count: 1 },
        ],
        departmentStats: [{ _id: null, count: 1 }],
      },
    ]) as unknown as typeof Employee.aggregate;

    const result = await listEmployees(
      { page: 1, limit: 20 },
      {
        userId: new mongoose.Types.ObjectId().toString(),
        role: UserRole.SHOP_OWNER,
        shopId,
      }
    );

    assert.equal(result.employees.length, 1);
    assert.equal("basicSalary" in result.employees[0], false);
    assert.equal("address" in result.employees[0], false);
    assert.equal(result.stats.activeCount, 1);
    assert.deepEqual(result.stats.departmentCounts, [
      { department: "UNASSIGNED", count: 1 },
    ]);
  });

  it("calculates service duration and profile completeness accurately", () => {
    const duration = calculateServiceDuration(
      new Date("2024-03-10T00:00:00.000Z"),
      new Date("2026-06-15T00:00:00.000Z")
    );
    assert.equal(duration.years, 2);
    assert.equal(duration.months, 3);
    assert.equal(duration.days, 5);
    assert.equal(duration.hasJoined, true);
    assert.equal(duration.formatted, "2 years, 3 months, 5 days");

    const futureDuration = calculateServiceDuration(
      new Date("2027-01-01T00:00:00.000Z"),
      new Date("2026-06-15T00:00:00.000Z")
    );
    assert.equal(futureDuration.hasJoined, false);
    assert.equal(futureDuration.formatted, "Not started yet");

    const partialProfile = calculateProfileCompleteness({
      fullName: "Riya",
      email: "riya@shop.com",
      joiningDate: new Date("2025-01-01"),
    });
    assert.equal(partialProfile.percentage, 25);
    assert.ok(partialProfile.missingFields.includes("department"));
    assert.ok(partialProfile.missingFields.includes("qualifications"));
  });

  it("serializes employee details safely with and without salary permission", () => {
    const raw = {
      _id: "emp-1",
      employeeId: "EMP-1",
      fullName: "Riya Sharma",
      email: "riya@shop.com",
      department: EmployeeDepartment.SALES,
      designation: "Sales Rep",
      basicSalary: 30000,
      salaryFrequency: "MONTHLY",
      notes: "Private note",
      deletedBy: "admin-1",
    };

    const withSalary = serializeEmployeeDetails(raw, { includeSalary: true });
    assert.equal(withSalary.employmentSummary.salary?.basicSalary, 30000);
    assert.equal(
      withSalary.employmentSummary.salary?.estimatedAnnualSalary,
      360000
    );
    assert.equal("notes" in withSalary.employee, false);

    const withoutSalary = serializeEmployeeDetails(raw, {
      includeSalary: false,
    });
    assert.equal("salary" in withoutSalary.employmentSummary, false);
    assert.equal("basicSalary" in withoutSalary.employee, false);
  });
});
