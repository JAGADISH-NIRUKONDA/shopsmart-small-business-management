import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mongoose from "mongoose";
import { User, UserRole } from "./User.js";

describe("User Model Validation", () => {
  it("allows SUPER_ADMIN without shopId", () => {
    const user = new User({
      name: "Platform Admin",
      email: "  Admin@ShopSmart.com ",
      passwordHash: "hashed-secret",
      role: UserRole.SUPER_ADMIN,
    });

    const validationError = user.validateSync();
    assert.equal(validationError, undefined);
    assert.equal(user.email, "admin@shopsmart.com");
    assert.equal(user.isActive, true);
    assert.equal(user.isEmailVerified, false);
  });

  for (const role of [
    UserRole.SHOP_OWNER,
    UserRole.EMPLOYEE,
    UserRole.CUSTOMER,
  ]) {
    it(`requires shopId for ${role}`, () => {
      const userWithoutShop = new User({
        name: "Test User",
        email: "user@shopsmart.com",
        passwordHash: "hashed-secret",
        role,
      });

      const error = userWithoutShop.validateSync();
      assert.ok(error, `Expected validation error for ${role} without shopId`);
      assert.ok(error.errors.shopId, "Expected shopId validation error");

      const userWithShop = new User({
        name: "Test User",
        email: "user@shopsmart.com",
        passwordHash: "hashed-secret",
        role,
        shopId: new mongoose.Types.ObjectId(),
      });

      assert.equal(userWithShop.validateSync(), undefined);
    });
  }

  it("rejects invalid roles", () => {
    const user = new User({
      name: "Invalid Role User",
      email: "invalid@shopsmart.com",
      passwordHash: "hashed-secret",
      role: "UNKNOWN_ROLE",
      shopId: new mongoose.Types.ObjectId(),
    });

    const error = user.validateSync();
    assert.ok(error);
    assert.ok(error.errors.role);
  });

  it("excludes passwordHash from JSON serialization", () => {
    const user = new User({
      name: "Owner",
      email: "owner@shopsmart.com",
      passwordHash: "super-secret-hash",
      role: UserRole.SHOP_OWNER,
      shopId: new mongoose.Types.ObjectId(),
    });

    const json = user.toJSON() as unknown as Record<string, unknown>;
    assert.equal("passwordHash" in json, false);

    const serialized = JSON.parse(JSON.stringify(user)) as Record<
      string,
      unknown
    >;
    assert.equal("passwordHash" in serialized, false);
  });
});
