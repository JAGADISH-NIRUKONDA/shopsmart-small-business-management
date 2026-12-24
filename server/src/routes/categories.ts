import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt } from "../middleware/auth.js";
import { Category, toCategorySlug } from "../models/Category.js";
import { Product } from "../models/Product.js";
import { UserRole } from "../models/User.js";

const objectIdSchema = z
  .string()
  .trim()
  .refine((value) => mongoose.Types.ObjectId.isValid(value), "Invalid ObjectId");

const createCategorySchema = z.object({
  shopId: objectIdSchema.optional(),
  name: z.string().trim().min(1, "Category name is required"),
  slug: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  parentId: objectIdSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});

const updateCategorySchema = createCategorySchema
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

const categoriesRouter = Router();

categoriesRouter.use(authenticateJwt);

categoriesRouter.get(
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

      const filter: Record<string, unknown> = { shopId };
      if (request.query.isActive === "true" || request.query.isActive === "false") {
        filter.isActive = request.query.isActive === "true";
      }

      if (typeof request.query.parentId === "string") {
        const parentId = request.query.parentId.trim();
        if (parentId === "null") {
          filter.parentId = null;
        } else if (mongoose.Types.ObjectId.isValid(parentId)) {
          filter.parentId = parentId;
        } else {
          response.status(400).json({ error: "Invalid parentId" });
          return;
        }
      }

      const categories = await Category.find(filter).sort({ name: 1 }).lean();
      response.status(200).json({ categories });
    } catch (error) {
      next(error);
    }
  }
);

categoriesRouter.post(
  "/",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = createCategorySchema.safeParse(request.body);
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

      const slug = toCategorySlug(parsed.data.slug ?? parsed.data.name);
      if (!slug) {
        response.status(400).json({ error: "Valid category slug is required" });
        return;
      }

      const existing = await Category.findOne({ shopId, slug }).lean();
      if (existing) {
        response
          .status(409)
          .json({ error: "Category with this slug already exists" });
        return;
      }

      const category = await Category.create({
        ...parsed.data,
        shopId,
        slug,
      });

      response.status(201).json({ category: category.toJSON() });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response
          .status(409)
          .json({ error: "Category with this slug already exists" });
        return;
      }
      next(error);
    }
  }
);

categoriesRouter.patch(
  "/:id",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid category id" });
        return;
      }

      const parsed = updateCategorySchema.safeParse(request.body);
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

      if (parsed.data.parentId && parsed.data.parentId === id) {
        response
          .status(400)
          .json({ error: "Category cannot be its own parent" });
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

      const updates: Record<string, unknown> = { ...parsed.data };
      if (parsed.data.slug !== undefined) {
        const slug = toCategorySlug(parsed.data.slug);
        if (!slug) {
          response.status(400).json({ error: "Valid category slug is required" });
          return;
        }
        updates.slug = slug;
      }

      const category = await Category.findOneAndUpdate(
        { _id: id, shopId },
        { $set: updates },
        { new: true, runValidators: true }
      ).lean();

      if (!category) {
        response.status(404).json({ error: "Category not found" });
        return;
      }

      response.status(200).json({ category });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response
          .status(409)
          .json({ error: "Category with this slug already exists" });
        return;
      }
      next(error);
    }
  }
);

categoriesRouter.get(
  "/:id/products",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid category id" });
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

      const category = await Category.findOne({ _id: id, shopId }).lean();
      if (!category) {
        response.status(404).json({ error: "Category not found" });
        return;
      }

      const products = await Product.find({
        shopId,
        categoryId: id,
        isArchived: false,
      })
        .sort({ createdAt: -1 })
        .lean();

      response.status(200).json({ category, products });
    } catch (error) {
      next(error);
    }
  }
);

export default categoriesRouter;
