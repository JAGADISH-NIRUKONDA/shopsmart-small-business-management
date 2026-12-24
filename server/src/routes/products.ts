import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt } from "../middleware/auth.js";
import { Brand } from "../models/Brand.js";
import { Category } from "../models/Category.js";
import { Product, isValidBarcode } from "../models/Product.js";
import { UserRole } from "../models/User.js";
import { MAX_PRODUCT_IMAGES, saveProductImage } from "../utils/imageUpload.js";
import { generateSku, normalizeSku } from "../utils/sku.js";

const objectIdSchema = z
  .string()
  .trim()
  .refine((value) => mongoose.Types.ObjectId.isValid(value), "Invalid ObjectId");

const createProductSchema = z.object({
  shopId: objectIdSchema.optional(),
  name: z.string().trim().min(1, "Product name is required"),
  sku: z.string().trim().min(1, "SKU is required").optional(),
  barcode: z
    .string()
    .trim()
    .refine(
      isValidBarcode,
      "Barcode must be 4-32 alphanumeric characters or hyphens"
    )
    .optional(),
  description: z.string().trim().optional(),
  categoryId: objectIdSchema.optional(),
  brandId: objectIdSchema.optional(),
  price: z.number().finite().min(0, "Price cannot be negative"),
  costPrice: z.number().finite().min(0, "Cost price cannot be negative").optional(),
  taxRate: z
    .number()
    .finite()
    .min(0, "Tax rate cannot be negative")
    .max(100, "Tax rate cannot exceed 100")
    .optional(),
  unit: z.string().trim().min(1).optional(),
  images: z.array(z.string().trim().min(1)).optional(),
  lowStockThreshold: z
    .number()
    .finite()
    .min(0, "Low stock threshold cannot be negative")
    .optional(),
  isActive: z.boolean().optional(),
});

const updateProductSchema = createProductSchema
  .omit({ shopId: true })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required to update",
  });

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveShopId(
  request: Request,
  overrideShopId?: string
): string | undefined {
  const shopId =
    request.user?.role === UserRole.SUPER_ADMIN
      ? overrideShopId ?? request.user.shopId
      : request.user?.shopId;

  return shopId && mongoose.Types.ObjectId.isValid(shopId) ? shopId : undefined;
}

const uploadImagesSchema = z.object({
  images: z
    .array(z.string().trim().min(1))
    .min(1, "At least one image is required")
    .max(MAX_PRODUCT_IMAGES, `Cannot upload more than ${MAX_PRODUCT_IMAGES} images at once`),
});

const productsRouter = Router();

productsRouter.use(authenticateJwt);

const ALLOWED_SORT_FIELDS = new Set(["createdAt", "name", "price", "sku"]);

productsRouter.get(
  "/",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const queryShopId =
        typeof request.query.shopId === "string"
          ? request.query.shopId.trim()
          : undefined;
      const shopId = resolveShopId(request, queryShopId);

      if (!shopId) {
        response.status(400).json({ error: "Valid shopId is required" });
        return;
      }

      const rawPage = Number(request.query.page ?? 1);
      const rawLimit = Number(request.query.limit ?? 20);
      const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
      const limit =
        Number.isInteger(rawLimit) && rawLimit > 0
          ? Math.min(rawLimit, 100)
          : 20;
      const skip = (page - 1) * limit;

      const filter: Record<string, unknown> = { shopId };
      if (request.query.includeArchived !== "true") {
        filter.isArchived = false;
      }

      if (typeof request.query.categoryId === "string") {
        const categoryId = request.query.categoryId.trim();
        if (!mongoose.Types.ObjectId.isValid(categoryId)) {
          response.status(400).json({ error: "Invalid categoryId" });
          return;
        }
        filter.categoryId = categoryId;
      }

      if (typeof request.query.brandId === "string") {
        const brandId = request.query.brandId.trim();
        if (!mongoose.Types.ObjectId.isValid(brandId)) {
          response.status(400).json({ error: "Invalid brandId" });
          return;
        }
        filter.brandId = brandId;
      }

      if (request.query.isActive === "true" || request.query.isActive === "false") {
        filter.isActive = request.query.isActive === "true";
      }

      const minPrice =
        typeof request.query.minPrice === "string"
          ? Number(request.query.minPrice)
          : undefined;
      const maxPrice =
        typeof request.query.maxPrice === "string"
          ? Number(request.query.maxPrice)
          : undefined;

      if (
        (minPrice !== undefined && !Number.isFinite(minPrice)) ||
        (maxPrice !== undefined && !Number.isFinite(maxPrice))
      ) {
        response.status(400).json({ error: "Invalid price filter" });
        return;
      }

      if (minPrice !== undefined || maxPrice !== undefined) {
        const priceFilter: Record<string, number> = {};
        if (minPrice !== undefined) priceFilter.$gte = minPrice;
        if (maxPrice !== undefined) priceFilter.$lte = maxPrice;
        filter.price = priceFilter;
      }

      const rawSortBy =
        typeof request.query.sortBy === "string"
          ? request.query.sortBy.trim()
          : "createdAt";
      const sortBy = ALLOWED_SORT_FIELDS.has(rawSortBy)
        ? rawSortBy
        : "createdAt";
      const sortOrder = request.query.sortOrder === "asc" ? 1 : -1;

      const [products, total] = await Promise.all([
        Product.find(filter)
          .sort({ [sortBy]: sortOrder })
          .skip(skip)
          .limit(limit)
          .lean(),
        Product.countDocuments(filter),
      ]);

      response.status(200).json({
        products,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

productsRouter.get(
  "/search",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const q =
        typeof request.query.q === "string" ? request.query.q.trim() : "";
      if (!q) {
        response.status(400).json({ error: "Search query q is required" });
        return;
      }

      const queryShopId =
        typeof request.query.shopId === "string"
          ? request.query.shopId.trim()
          : undefined;
      const shopId = resolveShopId(request, queryShopId);

      if (!shopId) {
        response.status(400).json({ error: "Valid shopId is required" });
        return;
      }

      const pattern = new RegExp(escapeRegex(q), "i");
      const products = await Product.find({
        shopId,
        isArchived: false,
        $or: [
          { name: pattern },
          { sku: pattern },
          { barcode: pattern },
          { description: pattern },
        ],
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      response.status(200).json({ query: q, products });
    } catch (error) {
      next(error);
    }
  }
);

productsRouter.get(
  "/:id",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid product id" });
        return;
      }

      const queryShopId =
        typeof request.query.shopId === "string"
          ? request.query.shopId.trim()
          : undefined;
      const shopId = resolveShopId(request, queryShopId);

      if (!shopId) {
        response.status(400).json({ error: "Valid shopId is required" });
        return;
      }

      const product = await Product.findOne({ _id: id, shopId }).lean();
      if (!product) {
        response.status(404).json({ error: "Product not found" });
        return;
      }

      response.status(200).json({ product });
    } catch (error) {
      next(error);
    }
  }
);

productsRouter.post(
  "/",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = createProductSchema.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const shopId = resolveShopId(request, parsed.data.shopId);

      if (!shopId) {
        response.status(400).json({ error: "Valid shopId is required" });
        return;
      }

      const normalizedSku = parsed.data.sku
        ? normalizeSku(parsed.data.sku)
        : generateSku(parsed.data.name);

      if (parsed.data.categoryId) {
        const category = await Category.findOne({
          _id: parsed.data.categoryId,
          shopId,
        }).lean();
        if (!category) {
          response.status(400).json({ error: "Category not found in this shop" });
          return;
        }
      }

      if (parsed.data.brandId) {
        const brand = await Brand.findOne({
          _id: parsed.data.brandId,
          shopId,
        }).lean();
        if (!brand) {
          response.status(400).json({ error: "Brand not found in this shop" });
          return;
        }
      }

      const existing = await Product.findOne({
        shopId,
        sku: normalizedSku,
      }).lean();

      if (existing) {
        response
          .status(409)
          .json({ error: "Product with this SKU already exists" });
        return;
      }

      const product = await Product.create({
        ...parsed.data,
        shopId,
        sku: normalizedSku,
      });

      response.status(201).json({ product: product.toJSON() });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response
          .status(409)
          .json({ error: "Product with this SKU or barcode already exists" });
        return;
      }
      next(error);
    }
  }
);

productsRouter.patch(
  "/:id",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid product id" });
        return;
      }

      const parsed = updateProductSchema.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const queryShopId =
        typeof request.query.shopId === "string"
          ? request.query.shopId.trim()
          : undefined;
      const shopId = resolveShopId(request, queryShopId);

      if (!shopId) {
        response.status(400).json({ error: "Valid shopId is required" });
        return;
      }

      const updates = {
        ...parsed.data,
        ...(parsed.data.sku ? { sku: parsed.data.sku.toUpperCase() } : {}),
      };

      if (parsed.data.categoryId) {
        const category = await Category.findOne({
          _id: parsed.data.categoryId,
          shopId,
        }).lean();
        if (!category) {
          response.status(400).json({ error: "Category not found in this shop" });
          return;
        }
      }

      if (parsed.data.brandId) {
        const brand = await Brand.findOne({
          _id: parsed.data.brandId,
          shopId,
        }).lean();
        if (!brand) {
          response.status(400).json({ error: "Brand not found in this shop" });
          return;
        }
      }

      const product = await Product.findOneAndUpdate(
        { _id: id, shopId, isArchived: false },
        { $set: updates },
        { new: true, runValidators: true }
      ).lean();

      if (!product) {
        response.status(404).json({ error: "Product not found" });
        return;
      }

      response.status(200).json({ product });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response
          .status(409)
          .json({ error: "Product with this SKU or barcode already exists" });
        return;
      }
      next(error);
    }
  }
);

productsRouter.delete(
  "/:id",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid product id" });
        return;
      }

      const queryShopId =
        typeof request.query.shopId === "string"
          ? request.query.shopId.trim()
          : undefined;
      const shopId = resolveShopId(request, queryShopId);

      if (!shopId) {
        response.status(400).json({ error: "Valid shopId is required" });
        return;
      }

      const product = await Product.findOneAndUpdate(
        { _id: id, shopId, isArchived: false },
        { $set: { isArchived: true, isActive: false, archivedAt: new Date() } },
        { new: true }
      ).lean();

      if (!product) {
        response.status(404).json({ error: "Product not found" });
        return;
      }

      response.status(200).json({ message: "Product archived", product });
    } catch (error) {
      next(error);
    }
  }
);

productsRouter.post(
  "/:id/images",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid product id" });
        return;
      }

      const parsed = uploadImagesSchema.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const queryShopId =
        typeof request.query.shopId === "string"
          ? request.query.shopId.trim()
          : undefined;
      const shopId = resolveShopId(request, queryShopId);

      if (!shopId) {
        response.status(400).json({ error: "Valid shopId is required" });
        return;
      }

      const existing = await Product.findOne({
        _id: id,
        shopId,
        isArchived: false,
      }).lean();

      if (!existing) {
        response.status(404).json({ error: "Product not found" });
        return;
      }

      const existingCount = Array.isArray(existing.images)
        ? existing.images.length
        : 0;
      if (existingCount + parsed.data.images.length > MAX_PRODUCT_IMAGES) {
        response.status(400).json({
          error: `Product cannot have more than ${MAX_PRODUCT_IMAGES} images`,
        });
        return;
      }

      const uploadedUrls = await Promise.all(
        parsed.data.images.map((image) => saveProductImage(image))
      );

      const product = await Product.findOneAndUpdate(
        { _id: id, shopId, isArchived: false },
        { $push: { images: { $each: uploadedUrls } } },
        { new: true }
      ).lean();

      response.status(200).json({ images: uploadedUrls, product });
    } catch (error) {
      next(error);
    }
  }
);

export default productsRouter;
