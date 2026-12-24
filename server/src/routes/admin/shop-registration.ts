import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt, requireRole } from "../../middleware/auth.js";
import { Shop, ShopStatus } from "../../models/Shop.js";
import { User, UserRole } from "../../models/User.js";

const registerShopSchema = z.object({
  name: z.string().trim().min(1, "Shop name is required"),
  ownerId: z
    .string()
    .trim()
    .refine(
      (value) => mongoose.Types.ObjectId.isValid(value),
      "Valid ownerId is required"
    ),
  email: z.string().trim().toLowerCase().email("Valid email is required").optional(),
  phone: z.string().trim().min(1).optional(),
  address: z.string().trim().min(1).optional(),
});

const updateShopSchema = z
  .object({
    name: z.string().trim().min(1, "Shop name cannot be empty").optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Valid email is required")
      .optional(),
    phone: z.string().trim().min(1, "Phone cannot be empty").optional(),
    address: z.string().trim().min(1, "Address cannot be empty").optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.email !== undefined ||
      data.phone !== undefined ||
      data.address !== undefined,
    "At least one shop field must be provided"
  );

const updateShopStatusSchema = z.object({
  status: z.enum([ShopStatus.ACTIVE, ShopStatus.INACTIVE], {
    error: "Status must be ACTIVE or INACTIVE",
  }),
});

function generateShopCode(): string {
  return `SHOP-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

const shopRegistrationRouter = Router();

shopRegistrationRouter.post(
  "/",
  authenticateJwt,
  requireRole(UserRole.SUPER_ADMIN),
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = registerShopSchema.safeParse(request.body);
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

      const { name, ownerId, email, phone, address } = parsed.data;

      const owner = await User.findById(ownerId)
        .select("_id role isActive")
        .lean();
      if (!owner || !owner.isActive || owner.role !== UserRole.SHOP_OWNER) {
        response
          .status(400)
          .json({ error: "Valid active SHOP_OWNER is required" });
        return;
      }

      const shop = await Shop.create({
        name,
        shopCode: generateShopCode(),
        owner: owner._id,
        email,
        phone,
        address,
        status: ShopStatus.ACTIVE,
      });

      response.status(201).json({
        shop: {
          id: shop._id.toString(),
          name: shop.name,
          shopCode: shop.shopCode,
          owner: shop.owner.toString(),
          ...(shop.email ? { email: shop.email } : {}),
          ...(shop.phone ? { phone: shop.phone } : {}),
          ...(shop.address ? { address: shop.address } : {}),
          status: shop.status,
          createdAt: shop.createdAt,
          updatedAt: shop.updatedAt,
        },
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: number }).code === 11000
      ) {
        response.status(409).json({ error: "Shop code already exists" });
        return;
      }

      next(error);
    }
  }
);

shopRegistrationRouter.get(
  "/:shopId",
  authenticateJwt,
  requireRole(UserRole.SUPER_ADMIN),
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const shopId = String(request.params.shopId ?? "");
      if (!mongoose.Types.ObjectId.isValid(shopId)) {
        response.status(400).json({ error: "Invalid shop ID" });
        return;
      }

      const shop = await Shop.findById(shopId).lean();
      if (!shop) {
        response.status(404).json({ error: "Shop not found" });
        return;
      }

      response.status(200).json({
        shop: {
          id: shop._id.toString(),
          name: shop.name,
          shopCode: shop.shopCode,
          owner: shop.owner.toString(),
          ...(shop.email ? { email: shop.email } : {}),
          ...(shop.phone ? { phone: shop.phone } : {}),
          ...(shop.address ? { address: shop.address } : {}),
          status: shop.status,
          createdAt: shop.createdAt,
          updatedAt: shop.updatedAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

shopRegistrationRouter.patch(
  "/:shopId",
  authenticateJwt,
  requireRole(UserRole.SUPER_ADMIN),
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const shopId = String(request.params.shopId ?? "");
      if (!mongoose.Types.ObjectId.isValid(shopId)) {
        response.status(400).json({ error: "Invalid shop ID" });
        return;
      }

      const parsed = updateShopSchema.safeParse(request.body);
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

      const shop = await Shop.findByIdAndUpdate(
        shopId,
        { $set: parsed.data },
        { new: true, runValidators: true }
      ).lean();

      if (!shop) {
        response.status(404).json({ error: "Shop not found" });
        return;
      }

      response.status(200).json({
        shop: {
          id: shop._id.toString(),
          name: shop.name,
          shopCode: shop.shopCode,
          owner: shop.owner.toString(),
          ...(shop.email ? { email: shop.email } : {}),
          ...(shop.phone ? { phone: shop.phone } : {}),
          ...(shop.address ? { address: shop.address } : {}),
          status: shop.status,
          createdAt: shop.createdAt,
          updatedAt: shop.updatedAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

shopRegistrationRouter.patch(
  "/:shopId/status",
  authenticateJwt,
  requireRole(UserRole.SUPER_ADMIN),
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const shopId = String(request.params.shopId ?? "");
      if (!mongoose.Types.ObjectId.isValid(shopId)) {
        response.status(400).json({ error: "Invalid shop ID" });
        return;
      }

      const parsed = updateShopStatusSchema.safeParse(request.body);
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

      const shop = await Shop.findByIdAndUpdate(
        shopId,
        { $set: { status: parsed.data.status } },
        { new: true, runValidators: true }
      ).lean();

      if (!shop) {
        response.status(404).json({ error: "Shop not found" });
        return;
      }

      response.status(200).json({
        shop: {
          id: shop._id.toString(),
          name: shop.name,
          shopCode: shop.shopCode,
          owner: shop.owner.toString(),
          ...(shop.email ? { email: shop.email } : {}),
          ...(shop.phone ? { phone: shop.phone } : {}),
          ...(shop.address ? { address: shop.address } : {}),
          status: shop.status,
          createdAt: shop.createdAt,
          updatedAt: shop.updatedAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default shopRegistrationRouter;
