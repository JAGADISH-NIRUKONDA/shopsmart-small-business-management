import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mongoose from "mongoose";
import { Employee, EmployeeRole } from "./Employee.js";

describe("Employee Model Validation", () => {
  it("validates a valid employee with defaults", async () => {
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
    assert.equal(employee.name, "Riya Sharma");
    assert.equal(employee.email, "riya@shopsmart.com");
    assert.equal(employee.isActive, true);
    assert.equal(employee.salary, 45000);
  });

  it("requires shopId, employeeCode, name, and email", async () => {
    const employee = new Employee({});
    await assert.rejects(
      () => employee.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(
          errors.shopId && errors.employeeCode && errors.name && errors.email
        );
      }
    );
  });

  it("rejects invalid role and negative salary", async () => {
    const employee = new Employee({
      shopId: new mongoose.Types.ObjectId(),
      employeeCode: "EMP-002",
      name: "Test",
      email: "test@shopsmart.com",
      role: "INVALID_ROLE",
      salary: -100,
    });
    await assert.rejects(
      () => employee.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(errors.role && errors.salary);
      }
    );
  });

  it("defines unique shop-scoped email and employeeCode indexes", () => {
    const indexes = Employee.schema.indexes();
    const emailIdx = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.email === 1
    );
    const codeIdx = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.employeeCode === 1
    );
    assert.equal(emailIdx?.[1].unique, true);
    assert.equal(codeIdx?.[1].unique, true);
  });
});
