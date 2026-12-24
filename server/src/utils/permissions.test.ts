import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { UserRole } from "../models/User.js";
import { hasPermission } from "./permissions.js";

describe("hasPermission utility", () => {
  it("returns false for missing user or empty permission", () => {
    assert.equal(hasPermission(null, "inventory:read"), false);
    assert.equal(hasPermission(undefined, "inventory:read"), false);
    assert.equal(
      hasPermission({ role: UserRole.SHOP_OWNER }, undefined),
      false
    );
    assert.equal(hasPermission({ role: UserRole.SHOP_OWNER }, "   "), false);
  });

  it("grants wildcard permissions to SUPER_ADMIN", () => {
    assert.equal(
      hasPermission({ role: UserRole.SUPER_ADMIN }, "anything:here"),
      true
    );
  });

  it("checks role-based and explicit user permissions", () => {
    assert.equal(
      hasPermission({ role: UserRole.CASHIER }, "sales:write"),
      true
    );
    assert.equal(
      hasPermission({ role: UserRole.CASHIER }, "users:manage"),
      false
    );
    assert.equal(
      hasPermission(
        { role: UserRole.CUSTOMER, permissions: ["custom:export"] },
        "custom:export"
      ),
      true
    );
  });
});
