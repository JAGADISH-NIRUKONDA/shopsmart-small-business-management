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

export default shopRegistrationRouter;
