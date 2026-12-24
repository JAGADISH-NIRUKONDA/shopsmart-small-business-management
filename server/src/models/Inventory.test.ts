import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mongoose from "mongoose";
import { Inventory } from "./Inventory.js";
import { StockMovement, StockMovementType } from "./StockMovement.js";

describe("Inventory & StockMovement models", () => {
  it("validates a valid inventory record with defaults", async () => {
    const inv = new Inventory({
      shopId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      quantity: 25,
    });
    await inv.validate();
    assert.equal(inv.quantity, 25);
    assert.equal(inv.reservedQuantity, 0);
    assert.equal(inv.reorderLevel, 10);
    assert.equal(inv.lastRestockedAt, null);
  });

  it("rejects negative inventory quantities", async () => {
    const inv = new Inventory({
      shopId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      quantity: -1,
      reservedQuantity: -2,
      reorderLevel: -5,
    });
    await assert.rejects(
      () => inv.validate(),
      (err: unknown) => {
        const errors = (err as mongoose.Error.ValidationError).errors;
        return Boolean(
          errors.quantity && errors.reservedQuantity && errors.reorderLevel
        );
      }
    );
  });

  it("defines unique shop-scoped productId index", () => {
    const idx = Inventory.schema
      .indexes()
      .find(([fields]) => fields.shopId === 1 && fields.productId === 1);
    assert.ok(idx);
    assert.equal(idx[1].unique, true);
  });

  it("validates StockMovement and rejects invalid type", async () => {
    const valid = new StockMovement({
      shopId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      type: StockMovementType.INITIAL,
      quantityChange: 20,
      previousQuantity: 0,
      newQuantity: 20,
    });
    await valid.validate();

    const invalid = new StockMovement({
      shopId: new mongoose.Types.ObjectId(),
      productId: new mongoose.Types.ObjectId(),
      type: "UNKNOWN",
      quantityChange: 5,
      previousQuantity: 0,
      newQuantity: 5,
    });
    await assert.rejects(
      () => invalid.validate(),
      (err: unknown) => Boolean((err as mongoose.Error.ValidationError).errors.type)
    );
  });
});
