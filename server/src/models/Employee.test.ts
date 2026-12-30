import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mongoose from "mongoose";
import {
  EMPLOYEE_DEPARTMENTS,
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  Employee,
  EmployeeDepartment,
  EmployeeRole,
  EmployeeStatus,
  EmploymentType,
  SALARY_FREQUENCIES,
  SENSITIVE_EMPLOYEE_FIELDS,
  SalaryFrequency,
  isValidEmployeeEmail,
  isValidEmployeeId,
  isValidEmployeePhone,
  normalizeEmployeeEmail,
  sanitizeEmployee,
} from "./Employee.js";

describe("Employee Model Validation", () => {
  it("validates a valid employee with defaults and legacy field aliases", async () => {
    const employee = new Employee({
      shopId: new mongoose.Types.ObjectId(),
      employeeCode: "  emp-001  ",
      name: "  Riya Sharma  ",
      email: "  Riya@ShopSmart.com ",
      role: EmployeeRole.ACCOUNTANT,
      salary: 45000,
    });

    await employee.validate();
    assert.equal(employee.employeeCode, "EMP-001");
    assert.equal(employee.employeeId, "EMP-001");
    assert.equal(employee.name, "Riya Sharma");
    assert.equal(employee.fullName, "Riya Sharma");
    assert.equal(employee.email, "riya@shopsmart.com");
    assert.equal(employee.status, EmployeeStatus.ACTIVE);
    assert.equal(employee.isActive, true);
    assert.equal(employee.employmentType, EmploymentType.FULL_TIME);
    assert.equal(employee.salaryFrequency, SalaryFrequency.MONTHLY);
    assert.equal(employee.salary, 45000);
    assert.equal(employee.basicSalary, 45000);
    assert.equal(employee.isDeleted, false);
    assert.equal(employee.deletedAt, null);
    assert.equal(employee.deletedBy, null);
    assert.ok(employee.joiningDate instanceof Date);
  });

  it("validates a full advanced employee profile", async () => {
    const shopId = new mongoose.Types.ObjectId();
    const managerId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();

    const employee = new Employee({
      shopId,
      userId,
      employeeId: "  emp-102 ",
      fullName: "  Aarav Patel ",
      email: "  Aarav.Patel@ShopSmart.com ",
      phone: " +91 98765-43210 ",
      department: EmployeeDepartment.INVENTORY,
      designation: "  Senior Inventory Lead ",
      role: EmployeeRole.INVENTORY_MANAGER,
      employmentType: EmploymentType.CONTRACT,
      joiningDate: new Date("2025-01-15T00:00:00.000Z"),
      basicSalary: 62000,
      salaryFrequency: SalaryFrequency.MONTHLY,
      status: EmployeeStatus.SUSPENDED,
      reportingManager: managerId,
      emergencyContact: {
        name: "  Meera Patel ",
        relationship: " Spouse ",
        phone: "+91 9876500000",
        email: " Meera@Example.com ",
      },
      address: {
        street: " 42 MG Road ",
        city: " Bengaluru ",
        state: " Karnataka ",
        postalCode: " 560001 ",
        country: " India ",
      },
      skills: ["  Inventory Audits ", "POS", "pos", "  ", "Forecasting"],
      qualifications: [
        {
          title: " B.Com in Supply Chain ",
          institution: " Bengaluru University ",
          fieldOfStudy: " Commerce ",
          year: 2019,
          credentialId: "CERT-901",
        },
      ],
      notes: "  Handles warehouse cycle counts. ",
    });

    await employee.validate();
    assert.equal(employee.employeeId, "EMP-102");
    assert.equal(employee.employeeCode, "EMP-102");
    assert.equal(employee.fullName, "Aarav Patel");
    assert.equal(employee.name, "Aarav Patel");
    assert.equal(employee.email, "aarav.patel@shopsmart.com");
    assert.equal(employee.status, EmployeeStatus.SUSPENDED);
    assert.equal(employee.isActive, false);
    assert.equal(employee.basicSalary, 62000);
    assert.equal(employee.salary, 62000);
    assert.equal(employee.reportingManager?.equals(managerId), true);
    assert.equal(employee.emergencyContact?.email, "meera@example.com");
    assert.deepEqual(employee.skills, [
      "Inventory Audits",
      "POS",
      "Forecasting",
    ]);
    assert.equal(employee.qualifications.length, 1);
    assert.equal(employee.qualifications[0]?.title, "B.Com in Supply Chain");
  });

  it("requires shopId, employeeId/employeeCode, fullName/name, and email", async () => {
    const employee = new Employee({});
    await assert.rejects(
      () => employee.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(
          errors.shopId &&
            errors.employeeId &&
            errors.employeeCode &&
            errors.fullName &&
            errors.name &&
            errors.email
        );
      }
    );
  });

  it("validates and normalizes email, phone, and employeeId formats", async () => {
    assert.equal(
      normalizeEmployeeEmail("  User@Example.COM "),
      "user@example.com"
    );
    assert.equal(isValidEmployeeEmail("user@example.com"), true);
    assert.equal(isValidEmployeeEmail("bad-email"), false);
    assert.equal(isValidEmployeePhone("+1 (555) 123-4567"), true);
    assert.equal(isValidEmployeePhone("abc"), false);
    assert.equal(isValidEmployeeId("emp_009"), true);
    assert.equal(isValidEmployeeId("x"), false);

    const invalid = new Employee({
      shopId: new mongoose.Types.ObjectId(),
      employeeId: "invalid id with spaces",
      fullName: "Test User",
      email: "not-an-email",
      phone: "12",
      emergencyContact: {
        name: "Contact",
        phone: "bad-phone",
        email: "bad-email",
      },
    });

    await assert.rejects(
      () => invalid.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(
          errors.employeeId &&
            errors.email &&
            errors.phone &&
            errors["emergencyContact.phone"] &&
            errors["emergencyContact.email"]
        );
      }
    );
  });

  it("rejects invalid role, employmentType, salaryFrequency, status, and negative salary", async () => {
    const employee = new Employee({
      shopId: new mongoose.Types.ObjectId(),
      employeeCode: "EMP-002",
      name: "Test User",
      email: "test@shopsmart.com",
      role: "INVALID_ROLE",
      employmentType: "FREELANCE",
      salaryFrequency: "QUARTERLY",
      status: "TERMINATED",
      basicSalary: -100,
    });

    await assert.rejects(
      () => employee.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(
          errors.role &&
            errors.employmentType &&
            errors.salaryFrequency &&
            errors.status &&
            errors.basicSalary &&
            errors.salary
        );
      }
    );
  });

  it("supports all employee statuses and keeps isActive synchronized", async () => {
    for (const status of EMPLOYEE_STATUSES) {
      const employee = new Employee({
        shopId: new mongoose.Types.ObjectId(),
        employeeId: `EMP-${status}`,
        fullName: "Status Tester",
        email: `${status.toLowerCase()}@shopsmart.com`,
        status,
      });

      await employee.validate();
      assert.equal(employee.status, status);
      assert.equal(employee.isActive, status === EmployeeStatus.ACTIVE);
    }

    const inactiveByFlag = new Employee({
      shopId: new mongoose.Types.ObjectId(),
      employeeCode: "EMP-FLAG",
      name: "Flag Tester",
      email: "flag@shopsmart.com",
      isActive: false,
    });
    await inactiveByFlag.validate();
    assert.equal(inactiveByFlag.status, EmployeeStatus.INACTIVE);
    assert.equal(inactiveByFlag.isActive, false);
  });

  it("rejects self-referencing reportingManager and invalid qualifications", async () => {
    const employeeId = new mongoose.Types.ObjectId();
    const employee = new Employee({
      _id: employeeId,
      shopId: new mongoose.Types.ObjectId(),
      employeeId: "EMP-SELF",
      fullName: "Self Manager",
      email: "self@shopsmart.com",
      reportingManager: employeeId,
      qualifications: [
        {
          institution: "Missing Title Institute",
          year: 1800,
        },
      ],
    });

    await assert.rejects(
      () => employee.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(
          errors.reportingManager &&
            errors["qualifications.0.title"] &&
            errors["qualifications.0.year"]
        );
      }
    );
  });

  it("supports soft deletion and restoration state transitions", async () => {
    const actorId = new mongoose.Types.ObjectId();
    const employee = new Employee({
      shopId: new mongoose.Types.ObjectId(),
      employeeId: "EMP-DEL",
      fullName: "Soft Delete Test",
      email: "delete@shopsmart.com",
      status: EmployeeStatus.ACTIVE,
    });
    await employee.validate();

    employee.markDeleted(actorId);
    assert.equal(employee.isDeleted, true);
    assert.ok(employee.deletedAt instanceof Date);
    assert.equal(employee.deletedBy?.equals(actorId), true);
    assert.equal(employee.status, EmployeeStatus.INACTIVE);
    assert.equal(employee.isActive, false);

    employee.markRestored();
    assert.equal(employee.isDeleted, false);
    assert.equal(employee.deletedAt, null);
    assert.equal(employee.deletedBy, null);

    assert.throws(
      () => employee.markDeleted("not-an-object-id"),
      /Invalid deletedBy user id/
    );
  });

  it("serializes safely by omitting sensitive fields by default", async () => {
    const employee = new Employee({
      shopId: new mongoose.Types.ObjectId(),
      employeeId: "EMP-SAFE",
      fullName: "Safe Serialize",
      email: "safe@shopsmart.com",
      department: EmployeeDepartment.FINANCE,
      basicSalary: 85000,
      salaryFrequency: SalaryFrequency.MONTHLY,
      emergencyContact: {
        name: "Emergency Person",
        phone: "+15550001111",
      },
      address: {
        street: "123 Main St",
        city: "Austin",
      },
      notes: "Confidential compensation review note",
      deletedBy: new mongoose.Types.ObjectId(),
    });
    await employee.validate();

    const json = employee.toJSON() as unknown as Record<string, unknown>;
    const stringified = JSON.parse(JSON.stringify(employee)) as Record<
      string,
      unknown
    >;
    const safeJson = employee.toSafeJSON();

    for (const field of SENSITIVE_EMPLOYEE_FIELDS) {
      assert.equal(field in json, false, `${field} should be omitted in toJSON`);
      assert.equal(
        field in stringified,
        false,
        `${field} should be omitted in JSON.stringify`
      );
      assert.equal(
        field in safeJson,
        false,
        `${field} should be omitted in toSafeJSON`
      );
    }

    assert.equal("__v" in json, false);
    assert.equal(json.employeeId, "EMP-SAFE");
    assert.equal(json.fullName, "Safe Serialize");
    assert.equal(json.email, "safe@shopsmart.com");
    assert.equal(json.department, EmployeeDepartment.FINANCE);

    const detailed = employee.toDetailedJSON();
    assert.equal(detailed.basicSalary, 85000);
    assert.equal(detailed.notes, "Confidential compensation review note");

    const sanitizedLean = sanitizeEmployee({
      _id: "emp-lean",
      fullName: "Lean User",
      basicSalary: 50000,
      salary: 50000,
      address: { city: "NYC" },
      __v: 0,
    });
    assert.equal("basicSalary" in sanitizedLean, false);
    assert.equal("salary" in sanitizedLean, false);
    assert.equal("address" in sanitizedLean, false);
    assert.equal("__v" in sanitizedLean, false);
    assert.equal(sanitizedLean.fullName, "Lean User");
  });

  it("defines timestamps and required database indexes", () => {
    assert.equal(Employee.schema.get("timestamps"), true);

    const indexes = Employee.schema.indexes();
    const employeeIdIdx = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.employeeId === 1
    );
    const codeIdx = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.employeeCode === 1
    );
    const emailIdx = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.email === 1
    );
    const departmentIdx = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.department === 1
    );
    const statusIdx = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.status === 1
    );
    const softDeleteIdx = indexes.find(
      ([fields]) =>
        fields.shopId === 1 && fields.isDeleted === 1 && fields.status === 1
    );

    assert.equal(employeeIdIdx?.[1].unique, true);
    assert.equal(codeIdx?.[1].unique, true);
    assert.equal(emailIdx?.[1].unique, true);
    assert.ok(departmentIdx);
    assert.ok(statusIdx);
    assert.ok(softDeleteIdx);
  });

  it("exports reusable employee constants", () => {
    assert.ok(EMPLOYEE_ROLES.includes(EmployeeRole.MANAGER));
    assert.ok(EMPLOYMENT_TYPES.includes(EmploymentType.FULL_TIME));
    assert.ok(EMPLOYEE_STATUSES.includes(EmployeeStatus.ACTIVE));
    assert.ok(EMPLOYEE_STATUSES.includes(EmployeeStatus.INACTIVE));
    assert.ok(EMPLOYEE_STATUSES.includes(EmployeeStatus.SUSPENDED));
    assert.ok(EMPLOYEE_STATUSES.includes(EmployeeStatus.RESIGNED));
    assert.ok(SALARY_FREQUENCIES.includes(SalaryFrequency.MONTHLY));
    assert.ok(EMPLOYEE_DEPARTMENTS.includes(EmployeeDepartment.SALES));
  });
});
