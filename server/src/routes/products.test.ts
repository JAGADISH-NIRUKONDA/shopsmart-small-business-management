import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { Brand } from "../models/Brand.js";
import { Category } from "../models/Category.js";
import { Product } from "../models/Product.js";
import { UserRole } from "../models/User.js";
import productsRouter from "./products.js";

const TEST_SECRET = "test-jwt-secret";
const originalFind = Product.find;
const originalBrandFindOne = Brand.findOne;
const originalCategoryFindOne = Category.findOne;
const originalCountDocuments = Product.countDocuments;
const originalFindOne = Product.findOne;
const originalFindOneAndUpdate = Product.findOneAndUpdate;
const originalCreate = Product.create;
const originalJwtSecret = process.env.JWT_SECRET;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/products", productsRouter);
  app.use(errorHandler);
  return app;
}

function makeToken(shopId: string) {
  return jwt.sign(
    { userId: new mongoose.Types.ObjectId().toString(), role: UserRole.SHOP_OWNER, shopId },
    TEST_SECRET
  );
}

afterEach(() => {
  Product.find = originalFind;
  Brand.findOne = originalBrandFindOne;
  Category.findOne = originalCategoryFindOne;
  Product.countDocuments = originalCountDocuments;
  Product.findOne = originalFindOne;
  Product.findOneAndUpdate = originalFindOneAndUpdate;
  Product.create = originalCreate;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
});

describe("POST /api/products", () => {
  it("requires authentication", async () => {
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Mouse", sku: "MS-1", price: 10 }),
      });
      assert.equal(res.status, 401);
    } finally {
      server.close();
    }
  });

  it("creates a product scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedData: Record<string, unknown> | undefined;

    Product.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof Product.findOne;

    Product.create = (async (data: Record<string, unknown>) => {
      capturedData = data;
      return {
        toJSON: () => ({ _id: "prod-1", ...data }),
      };
    }) as unknown as typeof Product.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({
          name: "Wireless Mouse",
          sku: "wm-001",
          price: 29.99,
          shopId: new mongoose.Types.ObjectId().toString(),
        }),
      });
      const body = (await res.json()) as { product: Record<string, unknown> };

      assert.equal(res.status, 201);
      assert.equal(capturedData?.shopId, shopId);
      assert.equal(capturedData?.sku, "WM-001");
      assert.equal(body.product.name, "Wireless Mouse");
    } finally {
      server.close();
    }
  });

  it("auto-generates SKU when omitted", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedData: Record<string, unknown> | undefined;

    Product.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof Product.findOne;

    Product.create = (async (data: Record<string, unknown>) => {
      capturedData = data;
      return {
        toJSON: () => ({ _id: "prod-2", ...data }),
      };
    }) as unknown as typeof Product.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({
          name: "Wireless Mouse",
          price: 29.99,
        }),
      });

      assert.equal(res.status, 201);
      assert.match(String(capturedData?.sku ?? ""), /^WIRMOU-[A-F0-9]{6}$/);
    } finally {
      server.close();
    }
  });

  it("rejects duplicate SKU with 409", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();

    Product.findOne = (() => ({
      lean: async () => ({ _id: "existing" }),
    })) as unknown as typeof Product.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Mouse", sku: "WM-001", price: 10 }),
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
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "", sku: "", price: -5 }),
      });

      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid barcode", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Cable", price: 10, barcode: "ab!" }),
      });

      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("returns 400 when categoryId does not exist in shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const categoryId = new mongoose.Types.ObjectId().toString();

    Category.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof Category.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Cable", price: 10, categoryId }),
      });
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("returns 400 when brandId does not exist in shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const brandId = new mongoose.Types.ObjectId().toString();

    Brand.findOne = (() => ({
      lean: async () => null,
    })) as unknown as typeof Brand.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Cable", price: 10, brandId }),
      });
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/products", () => {
  it("lists non-archived products with pagination scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const categoryId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedSort: Record<string, unknown> | undefined;
    let capturedSkip: number | undefined;
    let capturedLimit: number | undefined;

    Product.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: (sort: Record<string, unknown>) => {
          capturedSort = sort;
          return {
            skip: (skip: number) => {
              capturedSkip = skip;
              return {
                limit: (limit: number) => {
                  capturedLimit = limit;
                  return {
                    lean: async () => [{ _id: "prod-1", name: "Mouse", shopId }],
                  };
                },
              };
            },
          };
        },
      };
    }) as unknown as typeof Product.find;

    Product.countDocuments = (async () => 25) as unknown as typeof Product.countDocuments;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products?shopId=${new mongoose.Types.ObjectId().toString()}&page=2&limit=10&categoryId=${categoryId}&isActive=true&minPrice=10&maxPrice=50&sortBy=price&sortOrder=asc`,
        {
          headers: { Authorization: `Bearer ${makeToken(shopId)}` },
        }
      );
      const body = (await res.json()) as {
        products: Array<Record<string, unknown>>;
        pagination: { page: number; limit: number; total: number; totalPages: number };
      };

      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, {
        shopId,
        isArchived: false,
        categoryId,
        isActive: true,
        price: { $gte: 10, $lte: 50 },
      });
      assert.deepEqual(capturedSort, { price: 1 });
      assert.equal(capturedSkip, 10);
      assert.equal(capturedLimit, 10);
      assert.deepEqual(body.pagination, {
        page: 2,
        limit: 10,
        total: 25,
        totalPages: 3,
      });
      assert.equal(body.products.length, 1);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid categoryId filter", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products?categoryId=bad-id`,
        {
          headers: { Authorization: `Bearer ${makeToken(shopId)}` },
        }
      );
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("requires authentication", async () => {
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/products`);
      assert.equal(res.status, 401);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/products/:id", () => {
  it("returns product details scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Product.findOne = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        lean: async () => ({ _id: productId, name: "Mouse", shopId }),
      };
    }) as unknown as typeof Product.findOne;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as { product: Record<string, unknown> };

      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, { _id: productId, shopId });
      assert.equal(body.product._id, productId);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid product id", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/not-an-id`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("returns 404 when product is not found", async () => {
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
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      assert.equal(res.status, 404);
    } finally {
      server.close();
    }
  });
});

describe("PATCH /api/products/:id", () => {
  it("updates a product scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedUpdate: Record<string, unknown> | undefined;

    Product.findOneAndUpdate = ((
      filter: Record<string, unknown>,
      update: Record<string, unknown>
    ) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return {
        lean: async () => ({
          _id: productId,
          shopId,
          name: "Updated Mouse",
          sku: "WM-002",
          price: 39.99,
        }),
      };
    }) as unknown as typeof Product.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({
            name: "Updated Mouse",
            sku: "wm-002",
            price: 39.99,
          }),
        }
      );
      const body = (await res.json()) as { product: Record<string, unknown> };

      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, {
        _id: productId,
        shopId,
        isArchived: false,
      });
      assert.deepEqual(capturedUpdate, {
        $set: { name: "Updated Mouse", sku: "WM-002", price: 39.99 },
      });
      assert.equal(body.product.sku, "WM-002");
    } finally {
      server.close();
    }
  });

  it("rejects empty update payload with 400", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({}),
        }
      );
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("returns 404 when product is not found", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();

    Product.findOneAndUpdate = (() => ({
      lean: async () => null,
    })) as unknown as typeof Product.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ price: 25 }),
        }
      );
      assert.equal(res.status, 404);
    } finally {
      server.close();
    }
  });
});

describe("DELETE /api/products/:id", () => {
  it("archives a product scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedUpdate: { $set?: Record<string, unknown> } | undefined;

    Product.findOneAndUpdate = ((
      filter: Record<string, unknown>,
      update: { $set?: Record<string, unknown> }
    ) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return {
        lean: async () => ({
          _id: productId,
          shopId,
          isArchived: true,
          isActive: false,
        }),
      };
    }) as unknown as typeof Product.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${makeToken(shopId)}` },
        }
      );
      const body = (await res.json()) as {
        message: string;
        product: Record<string, unknown>;
      };

      assert.equal(res.status, 200);
      assert.equal(body.message, "Product archived");
      assert.deepEqual(capturedFilter, {
        _id: productId,
        shopId,
        isArchived: false,
      });
      assert.equal(capturedUpdate?.$set?.isArchived, true);
      assert.equal(capturedUpdate?.$set?.isActive, false);
      assert.ok(capturedUpdate?.$set?.archivedAt instanceof Date);
    } finally {
      server.close();
    }
  });

  it("returns 400 for invalid product id", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/bad-id`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${makeToken(shopId)}` },
        }
      );
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });

  it("returns 404 when product is not found or already archived", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();

    Product.findOneAndUpdate = (() => ({
      lean: async () => null,
    })) as unknown as typeof Product.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${makeToken(shopId)}` },
        }
      );
      assert.equal(res.status, 404);
    } finally {
      server.close();
    }
  });
});

describe("GET /api/products/search", () => {
  it("searches non-archived products scoped to authenticated user's shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;
    let capturedLimit: number | undefined;

    Product.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          limit: (limit: number) => {
            capturedLimit = limit;
            return {
              lean: async () => [{ _id: "prod-1", name: "Wireless Mouse", shopId }],
            };
          },
        }),
      };
    }) as unknown as typeof Product.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/search?q=mouse`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as {
        query: string;
        products: Array<Record<string, unknown>>;
      };

      assert.equal(res.status, 200);
      assert.equal(body.query, "mouse");
      assert.equal(capturedFilter?.shopId, shopId);
      assert.equal(capturedFilter?.isArchived, false);
      assert.ok(Array.isArray(capturedFilter?.$or));
      assert.equal(capturedLimit, 50);
      assert.equal(body.products.length, 1);
    } finally {
      server.close();
    }
  });

  it("returns 400 when search query q is missing", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/search?q=%20`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      assert.equal(res.status, 400);
    } finally {
      server.close();
    }
  });
});

describe("POST /api/products/:id/images", () => {
  it("appends validated image URLs to product", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    let capturedUpdate: Record<string, unknown> | undefined;

    Product.findOne = (() => ({
      lean: async () => ({
        _id: productId,
        shopId,
        isArchived: false,
        images: ["https://cdn.example.com/old.png"],
      }),
    })) as unknown as typeof Product.findOne;

    Product.findOneAndUpdate = ((
      _filter: Record<string, unknown>,
      update: Record<string, unknown>
    ) => {
      capturedUpdate = update;
      return {
        lean: async () => ({
          _id: productId,
          shopId,
          images: [
            "https://cdn.example.com/old.png",
            "https://cdn.example.com/new.png",
          ],
        }),
      };
    }) as unknown as typeof Product.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}/images`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ images: ["https://cdn.example.com/new.png"] }),
        }
      );
      const body = (await res.json()) as { images: string[] };

      assert.equal(res.status, 200);
      assert.deepEqual(body.images, ["https://cdn.example.com/new.png"]);
      assert.deepEqual(capturedUpdate, {
        $push: { images: { $each: ["https://cdn.example.com/new.png"] } },
      });
    } finally {
      server.close();
    }
  });

  it("returns 404 when product is not found", async () => {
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
      const res = await fetch(
        `http://127.0.0.1:${port}/api/products/${productId}/images`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ images: ["https://cdn.example.com/new.png"] }),
        }
      );
      assert.equal(res.status, 404);
    } finally {
      server.close();
    }
  });
});
