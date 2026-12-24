import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt } from "../middleware/auth.js";
import { Category, toCategorySlug } from "../models/Category.js";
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

export default categoriesRouter;
