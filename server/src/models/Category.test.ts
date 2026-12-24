import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mongoose from "mongoose";
import { Category, toCategorySlug } from "./Category.js";

describe("Category Model Validation", () => {
  it("validates a valid category with defaults", async () => {
    const category = new Category({
      shopId: new mongoose.Types.ObjectId(),
      name: "  Electronics  ",
      slug: "  ELECTRONICS  ",
    });

    await category.validate();
    assert.equal(category.name, "Electronics");
    assert.equal(category.slug, "electronics");
    assert.equal(category.description, "");
    assert.equal(category.parentId, null);
    assert.equal(category.isActive, true);
  });

  it("requires shopId, name, and slug", async () => {
    const category = new Category({});
    await assert.rejects(
      () => category.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(errors.shopId && errors.name && errors.slug);
      }
    );
  });

  it("converts names into clean slugs", () => {
    assert.equal(toCategorySlug("  Home & Kitchen! "), "home-kitchen");
    assert.equal(toCategorySlug("USB-C Cables"), "usb-c-cables");
  });

  it("defines unique shop-scoped slug index", () => {
    const slugIndex = Category.schema
      .indexes()
      .find(([fields]) => fields.shopId === 1 && fields.slug === 1);
    assert.ok(slugIndex);
    assert.equal(slugIndex[1].unique, true);
  });
});
