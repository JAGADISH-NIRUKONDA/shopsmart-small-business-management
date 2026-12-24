import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mongoose from "mongoose";
import { Product } from "./Product.js";

describe("Product Model Validation", () => {
  it("validates a valid product with defaults", () => {
    const product = new Product({
      shopId: new mongoose.Types.ObjectId(),
      name: "  Wireless Mouse  ",
      sku: "  wm-001  ",
      price: 29.99,
    });

    const error = product.validateSync();
    assert.equal(error, undefined);
    assert.equal(product.name, "Wireless Mouse");
    assert.equal(product.sku, "WM-001");
    assert.equal(product.costPrice, 0);
    assert.equal(product.taxRate, 0);
    assert.equal(product.unit, "pcs");
    assert.deepEqual(product.images, []);
    assert.equal(product.lowStockThreshold, 10);
    assert.equal(product.isActive, true);
    assert.equal(product.isArchived, false);
    assert.equal(product.archivedAt, null);
  });

  it("requires shopId, name, sku, and price", () => {
    const product = new Product({});
    const error = product.validateSync();

    assert.ok(error);
    assert.ok(error.errors.shopId);
    assert.ok(error.errors.name);
    assert.ok(error.errors.sku);
    assert.ok(error.errors.price);
  });

  it("rejects negative price, costPrice, and lowStockThreshold", () => {
    const product = new Product({
      shopId: new mongoose.Types.ObjectId(),
      name: "Keyboard",
      sku: "KB-001",
      price: -5,
      costPrice: -1,
      lowStockThreshold: -2,
    });

    const error = product.validateSync();
    assert.ok(error);
    assert.ok(error.errors.price);
    assert.ok(error.errors.costPrice);
    assert.ok(error.errors.lowStockThreshold);
  });

  it("rejects taxRate outside 0..100", () => {
    const product = new Product({
      shopId: new mongoose.Types.ObjectId(),
      name: "Monitor",
      sku: "MN-001",
      price: 199,
      taxRate: 120,
    });

    const error = product.validateSync();
    assert.ok(error);
    assert.ok(error.errors.taxRate);
  });

  it("defines unique shop-scoped sku index", () => {
    const indexes = Product.schema.indexes();
    const skuIndex = indexes.find(
      ([fields]) => fields.shopId === 1 && fields.sku === 1
    );

    assert.ok(skuIndex);
    assert.equal(skuIndex[1].unique, true);
  });

  it("accepts valid barcode formats and rejects invalid barcodes", () => {
    const valid = new Product({
      shopId: new mongoose.Types.ObjectId(),
      name: "Scanner Item",
      sku: "SC-001",
      barcode: "8901234567890",
      price: 15,
    });
    assert.equal(valid.validateSync(), undefined);

    const tooShort = new Product({
      shopId: new mongoose.Types.ObjectId(),
      name: "Scanner Item",
      sku: "SC-002",
      barcode: "12",
      price: 15,
    });
    assert.ok(tooShort.validateSync()?.errors.barcode);

    const invalidChars = new Product({
      shopId: new mongoose.Types.ObjectId(),
      name: "Scanner Item",
      sku: "SC-003",
      barcode: "1234$#@!",
      price: 15,
    });
    assert.ok(invalidChars.validateSync()?.errors.barcode);
  });
});
