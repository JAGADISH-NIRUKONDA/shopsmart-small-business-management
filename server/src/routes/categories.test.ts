import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { Category } from "../models/Category.js";
import { Product } from "../models/Product.js";
import { UserRole } from "../models/User.js";
import categoriesRouter from "./categories.js";

const TEST_SECRET = "test-jwt-secret";
const originalFind = Category.find;
const originalProductFind = Product.find;
const originalFindOne = Category.findOne;
const originalFindOneAndUpdate = Category.findOneAndUpdate;
const originalCreate = Category.create;
const originalJwtSecret = process.env.JWT_SECRET;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/categories", categoriesRouter);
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
  Category.find = originalFind;
  Product.find = originalProductFind;
  Category.findOne = originalFindOne;
  Category.findOneAndUpdate = originalFindOneAndUpdate;
  Category.create = originalCreate;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
});

describe("POST /api/categories", () => {
  it("requires authentication", async () => {
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/categories`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Electronics" }),
      });
      assert.equal(res.status, 401);
    } finally {
      server.close();
    }
  });

  it("creates a category with auto-generated slug scoped to shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedData: Record<string, unknown> | undefined;

    Category.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof Category.findOne;

    Category.create = (async (data: Record<string, unknown>) => {
      capturedData = data;
      return { toJSON: () => ({ _id: "cat-1", ...data }) };
    }) as unknown as typeof Category.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/categories`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({
          name: "Home & Kitchen",
          shopId: new mongoose.Types.ObjectId().toString(),
        }),
      });
      const body = (await res.json()) as { category: Record<string, unknown> };

      assert.equal(res.status, 201);
      assert.equal(capturedData?.shopId, shopId);
      assert.equal(capturedData?.slug, "home-kitchen");
      assert.equal(body.category.name, "Home & Kitchen");
    } finally {
      server.close();
    }
  });

  it("rejects duplicate slug with 409", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();

    Category.findOne = (() => ({
      lean: async () => ({ _id: "existing" }),
    })) as unknown as typeof Category.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/categories`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Electronics" }),
      });
      assert.equal(res.status, 409);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid payload", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/categories`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "" }),
      });
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/categories", () => {
  it("lists categories scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Category.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          lean: async () => [
            { _id: "cat-1", name: "Electronics", shopId, isActive: true },
          ],
        }),
      };
    }) as unknown as typeof Category.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/categories?isActive=true&parentId=null`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as {
        categories: Array<Record<string, unknown>>;
      };

      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, {
        shopId,
        isActive: true,
        parentId: null,
      });
      assert.equal(body.categories.length, 1);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid parentId", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/categories?parentId=bad-id`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });
});

describe("PATCH /api/categories/:id", () => {
  it("updates a category scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const categoryId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedUpdate: Record<string, unknown> | undefined;

    Category.findOneAndUpdate = ((
      filter: Record<string, unknown>,
      update: Record<string, unknown>
    ) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return {
        lean: async () => ({
          _id: categoryId,
          shopId,
          name: "Audio Gear",
          slug: "audio-gear",
        }),
      };
    }) as unknown as typeof Category.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/categories/${categoryId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ name: "Audio Gear", slug: "Audio Gear!" }),
        }
      );
      const body = (await res.json()) as { category: Record<string, unknown> };

      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, { _id: categoryId, shopId });
      assert.deepEqual(capturedUpdate, {
        $set: { name: "Audio Gear", slug: "audio-gear" },
      });
      assert.equal(body.category.slug, "audio-gear");
    } finally {
      server.close();
    }
  });

  it("rejects self-parenting with 400", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const categoryId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/categories/${categoryId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ parentId: categoryId }),
        }
      );
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("returns 404 when category is not found", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const categoryId = new mongoose.Types.ObjectId().toString();

    Category.findOneAndUpdate = (() => ({
      lean: async () => null,
    })) as unknown as typeof Category.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/categories/${categoryId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ isActive: false }),
        }
      );
      assert.equal(res.status, 404);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/categories/:id/products", () => {
  it("lists non-archived products belonging to category", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const categoryId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Category.findOne = (() => ({
      lean: async () => ({ _id: categoryId, shopId, name: "Electronics" }),
    })) as unknown as typeof Category.findOne;

    Product.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          lean: async () => [{ _id: "prod-1", name: "Mouse", categoryId }],
        }),
      };
    }) as unknown as typeof Product.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/categories/${categoryId}/products`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as { products: Array<Record<string, unknown>> };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, {
        shopId,
        categoryId,
        isArchived: false,
      });
      assert.equal(body.products.length, 1);
    } finally {
      server.close();
    }
  });
});
