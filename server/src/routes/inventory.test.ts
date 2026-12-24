import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { Inventory } from "../models/Inventory.js";
import { Product } from "../models/Product.js";
import { StockMovement, StockMovementType } from "../models/StockMovement.js";
import { UserRole } from "../models/User.js";
import inventoryRouter from "./inventory.js";

const TEST_SECRET = "test-jwt-secret";
const originalInvFind = Inventory.find;
const originalInvFindOne = Inventory.findOne;
const originalInvFindOneAndUpdate = Inventory.findOneAndUpdate;
const originalInvCreate = Inventory.create;
const originalProductFindOne = Product.findOne;
const originalMovementFind = StockMovement.find;
const originalMovementCount = StockMovement.countDocuments;
const originalMovementCreate = StockMovement.create;
const originalJwtSecret = process.env.JWT_SECRET;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/inventory", inventoryRouter);
  app.use(errorHandler);
  return app;
}

function makeToken(shopId: string) {
  return jwt.sign(
    {
      userId: new mongoose.Types.ObjectId().toString(),
      role: UserRole.SHOP_OWNER,
      shopId,
    },
    TEST_SECRET
  );
}

afterEach(() => {
  Inventory.find = originalInvFind;
  Inventory.findOne = originalInvFindOne;
  Inventory.findOneAndUpdate = originalInvFindOneAndUpdate;
  Inventory.create = originalInvCreate;
  Product.findOne = originalProductFindOne;
  StockMovement.find = originalMovementFind;
  StockMovement.countDocuments = originalMovementCount;
  StockMovement.create = originalMovementCreate;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
});

describe("POST /api/inventory/initial", () => {
  it("creates initial inventory and records INITIAL movement", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    const invId = new mongoose.Types.ObjectId();
    let capturedMovement: Record<string, unknown> | undefined;

    Product.findOne = (() => ({
      lean: async () => ({ _id: productId, shopId, lowStockThreshold: 5 }),
    })) as unknown as typeof Product.findOne;

    Inventory.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof Inventory.findOne;

    Inventory.create = (async (data: Record<string, unknown>) => ({
      _id: invId,
      toJSON: () => ({ _id: invId.toString(), ...data }),
    })) as unknown as typeof Inventory.create;

    StockMovement.create = (async (data: Record<string, unknown>) => {
      capturedMovement = data;
      return { toJSON: () => ({ _id: "mov-1", ...data }) };
    }) as unknown as typeof StockMovement.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory/initial`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ productId, quantity: 50, location: "Aisle 2" }),
      });
      const body = (await res.json()) as {
        inventory: Record<string, unknown>;
        movement: Record<string, unknown>;
      };

      assert.equal(res.status, 201);
      assert.equal(body.inventory.quantity, 50);
      assert.equal(body.inventory.reorderLevel, 5);
      assert.equal(capturedMovement?.type, StockMovementType.INITIAL);
      assert.equal(capturedMovement?.newQuantity, 50);
    } finally {
      server.close();
    }
  });

  it("returns 404 when product does not exist in shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();

    Product.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof Product.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory/initial`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ productId, quantity: 10 }),
      });
      assert.equal(res.status, 404);
    } finally {
      server.close();
    }
  });

  it("returns 409 when inventory already exists", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();

    Product.findOne = (() => ({
      lean: async () => ({ _id: productId, shopId }),
    })) as unknown as typeof Product.findOne;

    Inventory.findOne = (() => ({
      lean: async () => ({ _id: "existing" }),
    })) as unknown as typeof Inventory.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory/initial`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ productId, quantity: 10 }),
      });
      assert.equal(res.status, 409);
    } finally {
      server.close();
    }
  });

  it("lists inventory scoped to shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Inventory.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          lean: async () => [{ _id: "inv-1", shopId, quantity: 20 }],
        }),
      };
    }) as unknown as typeof Inventory.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory`, {
        headers: { Authorization: `Bearer ${makeToken(shopId)}` },
      });
      const body = (await res.json()) as {
        inventory: Array<Record<string, unknown>>;
      };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, { shopId });
      assert.equal(body.inventory.length, 1);
    } finally {
      server.close();
    }
  });
});

describe("POST /api/inventory/adjust", () => {
  it("adjusts stock quantity and logs movement", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    const invId = new mongoose.Types.ObjectId();
    let capturedMovement: Record<string, unknown> | undefined;

    Inventory.findOne = (() => ({
      lean: async () => ({ _id: invId, shopId, productId, quantity: 20 }),
    })) as unknown as typeof Inventory.findOne;

    Inventory.findOneAndUpdate = (() => ({
      lean: async () => ({ _id: invId, shopId, productId, quantity: 15 }),
    })) as unknown as typeof Inventory.findOneAndUpdate;

    StockMovement.create = (async (data: Record<string, unknown>) => {
      capturedMovement = data;
      return { toJSON: () => ({ _id: "mov-2", ...data }) };
    }) as unknown as typeof StockMovement.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory/adjust`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({
          productId,
          quantityChange: -5,
          type: StockMovementType.DAMAGE,
          reason: "Broken box",
        }),
      });
      const body = (await res.json()) as {
        inventory: { quantity: number };
      };
      assert.equal(res.status, 200);
      assert.equal(body.inventory.quantity, 15);
      assert.equal(capturedMovement?.previousQuantity, 20);
      assert.equal(capturedMovement?.newQuantity, 15);
      assert.equal(capturedMovement?.type, StockMovementType.DAMAGE);
    } finally {
      server.close();
    }
  });

  it("rejects adjustment that would result in negative stock", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();

    Inventory.findOne = (() => ({
      lean: async () => ({ _id: new mongoose.Types.ObjectId(), shopId, quantity: 3 }),
    })) as unknown as typeof Inventory.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory/adjust`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ productId, quantityChange: -5 }),
      });
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/inventory/movements", () => {
  it("lists stock movement history with filters and pagination", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    StockMovement.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: async () => [
                { _id: "mov-1", type: StockMovementType.ADJUSTMENT, quantityChange: -5 },
              ],
            }),
          }),
        }),
      };
    }) as unknown as typeof StockMovement.find;

    StockMovement.countDocuments = (async () => 1) as unknown as typeof StockMovement.countDocuments;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/inventory/movements?productId=${productId}&type=ADJUSTMENT&page=1&limit=10`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as {
        movements: Array<Record<string, unknown>>;
        pagination: { total: number };
      };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, {
        shopId,
        productId,
        type: StockMovementType.ADJUSTMENT,
      });
      assert.equal(body.movements.length, 1);
      assert.equal(body.pagination.total, 1);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/inventory/low-stock", () => {
  it("detects items with quantity > 0 and <= reorderLevel", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Inventory.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          lean: async () => [{ _id: "inv-1", shopId, quantity: 4, reorderLevel: 10 }],
        }),
      };
    }) as unknown as typeof Inventory.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory/low-stock`, {
        headers: { Authorization: `Bearer ${makeToken(shopId)}` },
      });
      const body = (await res.json()) as { items: Array<Record<string, unknown>>; count: number };
      assert.equal(res.status, 200);
      assert.equal(capturedFilter?.shopId, shopId);
      assert.deepEqual(capturedFilter?.quantity, { $gt: 0 });
      assert.deepEqual(capturedFilter?.$expr, {
        $lte: ["$quantity", "$reorderLevel"],
      });
      assert.equal(body.count, 1);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/inventory/out-of-stock", () => {
  it("detects items with quantity <= 0", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Inventory.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          lean: async () => [{ _id: "inv-2", shopId, quantity: 0 }],
        }),
      };
    }) as unknown as typeof Inventory.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inventory/out-of-stock`, {
        headers: { Authorization: `Bearer ${makeToken(shopId)}` },
      });
      const body = (await res.json()) as {
        items: Array<Record<string, unknown>>;
        count: number;
      };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, { shopId, quantity: { $lte: 0 } });
      assert.equal(body.count, 1);
    } finally {
      server.close();
    }
  });
});
