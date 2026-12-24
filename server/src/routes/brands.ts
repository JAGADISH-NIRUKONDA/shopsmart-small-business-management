import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt } from "../middleware/auth.js";
import { Brand, toBrandSlug } from "../models/Brand.js";
import { Product } from "../models/Product.js";
import { UserRole } from "../models/User.js";

const objectIdSchema = z
  .string()
  .trim()
  .refine((value) => mongoose.Types.ObjectId.isValid(value), "Invalid ObjectId");

const createBrandSchema = z.object({
  shopId: objectIdSchema.optional(),
  name: z.string().trim().min(1, "Brand name is required"),
  slug: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  logoUrl: z.string().trim().optional(),
  isActive: z.boolean().optional(),
});

const updateBrandSchema = createBrandSchema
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

const brandsRouter = Router();

brandsRouter.use(authenticateJwt);

brandsRouter.get(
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

      const brands = await Brand.find(filter).sort({ name: 1 }).lean();
      response.status(200).json({ brands });
    } catch (error) {
      next(error);
    }
  }
);

brandsRouter.post(
  "/",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = createBrandSchema.safeParse(request.body);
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

      const slug = toBrandSlug(parsed.data.slug ?? parsed.data.name);
      if (!slug) {
        response.status(400).json({ error: "Valid brand slug is required" });
        return;
      }

      const existing = await Brand.findOne({ shopId, slug }).lean();
      if (existing) {
        response
          .status(409)
          .json({ error: "Brand with this slug already exists" });
        return;
      }

      const brand = await Brand.create({
        ...parsed.data,
        shopId,
        slug,
      });

      response.status(201).json({ brand: brand.toJSON() });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response
          .status(409)
          .json({ error: "Brand with this slug already exists" });
        return;
      }
      next(error);
    }
  }
);

brandsRouter.patch(
  "/:id",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid brand id" });
        return;
      }

      const parsed = updateBrandSchema.safeParse(request.body);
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

      const updates: Record<string, unknown> = { ...parsed.data };
      if (parsed.data.slug !== undefined) {
        const slug = toBrandSlug(parsed.data.slug);
        if (!slug) {
          response.status(400).json({ error: "Valid brand slug is required" });
          return;
        }
        updates.slug = slug;
      }

      const brand = await Brand.findOneAndUpdate(
        { _id: id, shopId },
        { $set: updates },
        { new: true, runValidators: true }
      ).lean();

      if (!brand) {
        response.status(404).json({ error: "Brand not found" });
        return;
      }

      response.status(200).json({ brand });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response
          .status(409)
          .json({ error: "Brand with this slug already exists" });
        return;
      }
      next(error);
    }
  }
);

brandsRouter.get(
  "/:id/products",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid brand id" });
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

      const brand = await Brand.findOne({ _id: id, shopId }).lean();
      if (!brand) {
        response.status(404).json({ error: "Brand not found" });
        return;
      }

      const products = await Product.find({
        shopId,
        brandId: id,
        isArchived: false,
      })
        .sort({ createdAt: -1 })
        .lean();

      response.status(200).json({ brand, products });
    } catch (error) {
      next(error);
    }
  }
);

export default brandsRouter;
