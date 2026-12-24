import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { errorHandler } from "../middleware/errorHandler.js";
import { Brand, toBrandSlug } from "../models/Brand.js";
import { Product } from "../models/Product.js";
import { UserRole } from "../models/User.js";
import brandsRouter from "./brands.js";

const TEST_SECRET = "test-jwt-secret";
const originalFind = Brand.find;
const originalProductFind = Product.find;
const originalFindOne = Brand.findOne;
const originalFindOneAndUpdate = Brand.findOneAndUpdate;
const originalCreate = Brand.create;
const originalJwtSecret = process.env.JWT_SECRET;

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/brands", brandsRouter);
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
  Brand.find = originalFind;
  Product.find = originalProductFind;
  Brand.findOne = originalFindOne;
  Brand.findOneAndUpdate = originalFindOneAndUpdate;
  Brand.create = originalCreate;
  if (originalJwtSecret === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = originalJwtSecret;
  }
});

describe("Brand model & API", () => {
  it("validates brand schema and slug helper", async () => {
    const brand = new Brand({
      shopId: new mongoose.Types.ObjectId(),
      name: "  Logitech  ",
      slug: "LOGITECH",
    });
    await brand.validate();
    assert.equal(brand.name, "Logitech");
    assert.equal(brand.slug, "logitech");
    assert.equal(brand.isActive, true);
    assert.equal(toBrandSlug("HP Enterprise!"), "hp-enterprise");
  });

  it("lists brands scoped to shop", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Brand.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          lean: async () => [{ _id: "brand-1", name: "Logitech", shopId }],
        }),
      };
    }) as unknown as typeof Brand.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/brands?isActive=true`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as { brands: Array<Record<string, unknown>> };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, { shopId, isActive: true });
      assert.equal(body.brands.length, 1);
    } finally {
      server.close();
    }
  });

  it("creates a brand with auto-slug and rejects duplicates with 409", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    let capturedData: Record<string, unknown> | undefined;

    Brand.findOne = (() => ({ lean: async () => null })) as unknown as typeof Brand.findOne;
    Brand.create = (async (data: Record<string, unknown>) => {
      capturedData = data;
      return { toJSON: () => ({ _id: "brand-1", ...data }) };
    }) as unknown as typeof Brand.create;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/brands`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Apple Inc." }),
      });
      assert.equal(res.status, 201);
      assert.equal(capturedData?.shopId, shopId);
      assert.equal(capturedData?.slug, "apple-inc");

      Brand.findOne = (() => ({
        lean: async () => ({ _id: "existing" }),
      })) as unknown as typeof Brand.findOne;

      const dup = await fetch(`http://127.0.0.1:${port}/api/brands`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${makeToken(shopId)}`,
        },
        body: JSON.stringify({ name: "Apple Inc." }),
      });
      assert.equal(dup.status, 409);
    } finally {
      server.close();
    }
  });

  it("updates a brand and returns 404 when missing", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const brandId = new mongoose.Types.ObjectId().toString();

    Brand.findOneAndUpdate = (() => ({
      lean: async () => ({ _id: brandId, shopId, name: "Sony", slug: "sony" }),
    })) as unknown as typeof Brand.findOneAndUpdate;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const ok = await fetch(
        `http://127.0.0.1:${port}/api/brands/${brandId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ name: "Sony", slug: "Sony" }),
        }
      );
      assert.equal(ok.status, 200);

      Brand.findOneAndUpdate = (() => ({
        lean: async () => null,
      })) as unknown as typeof Brand.findOneAndUpdate;

      const missing = await fetch(
        `http://127.0.0.1:${port}/api/brands/${brandId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${makeToken(shopId)}`,
          },
          body: JSON.stringify({ isActive: false }),
        }
      );
      assert.equal(missing.status, 404);
    } finally {
      server.close();
    }
  });

  it("lists non-archived products belonging to brand", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const shopId = new mongoose.Types.ObjectId().toString();
    const brandId = new mongoose.Types.ObjectId().toString();
    let capturedFilter: Record<string, unknown> | undefined;

    Brand.findOne = (() => ({
      lean: async () => ({ _id: brandId, shopId, name: "Sony" }),
    })) as unknown as typeof Brand.findOne;

    Product.find = ((filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          lean: async () => [{ _id: "prod-1", name: "Headphones", brandId }],
        }),
      };
    }) as unknown as typeof Product.find;

    const server = createApp().listen(0);
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;

    try {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/brands/${brandId}/products`,
        { headers: { Authorization: `Bearer ${makeToken(shopId)}` } }
      );
      const body = (await res.json()) as { products: Array<Record<string, unknown>> };
      assert.equal(res.status, 200);
      assert.deepEqual(capturedFilter, {
        shopId,
        brandId,
        isArchived: false,
      });
      assert.equal(body.products.length, 1);
    } finally {
      server.close();
    }
  });
});
