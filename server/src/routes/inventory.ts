import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt } from "../middleware/auth.js";
import { Inventory } from "../models/Inventory.js";
import { Product } from "../models/Product.js";
import { StockMovement, StockMovementType } from "../models/StockMovement.js";
import { UserRole } from "../models/User.js";

const objectIdSchema = z
  .string()
  .trim()
  .refine((value) => mongoose.Types.ObjectId.isValid(value), "Invalid ObjectId");

const initialStockSchema = z.object({
  shopId: objectIdSchema.optional(),
  productId: objectIdSchema,
  quantity: z.number().finite().min(0, "Quantity cannot be negative"),
  reorderLevel: z.number().finite().min(0).optional(),
  location: z.string().trim().optional(),
});

const adjustStockSchema = z.object({
  shopId: objectIdSchema.optional(),
  productId: objectIdSchema,
  quantityChange: z
    .number()
    .finite()
    .refine((value) => value !== 0, "quantityChange must be non-zero"),
  type: z
    .enum([
      StockMovementType.ADJUSTMENT,
      StockMovementType.PURCHASE,
      StockMovementType.SALE,
      StockMovementType.RETURN,
      StockMovementType.DAMAGE,
    ])
    .optional(),
  reason: z.string().trim().optional(),
  referenceId: z.string().trim().optional(),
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

const inventoryRouter = Router();

inventoryRouter.use(authenticateJwt);

inventoryRouter.get(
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

      const items = await Inventory.find({ shopId })
        .sort({ updatedAt: -1 })
        .lean();

      response.status(200).json({ inventory: items });
    } catch (error) {
      next(error);
    }
  }
);

inventoryRouter.get(
  "/movements",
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

      if (typeof request.query.productId === "string") {
        const productId = request.query.productId.trim();
        if (!mongoose.Types.ObjectId.isValid(productId)) {
          response.status(400).json({ error: "Invalid productId" });
          return;
        }
        filter.productId = productId;
      }

      if (typeof request.query.type === "string") {
        const type = request.query.type.trim().toUpperCase();
        if (!Object.values(StockMovementType).includes(type as (typeof StockMovementType)[keyof typeof StockMovementType])) {
          response.status(400).json({ error: "Invalid movement type" });
          return;
        }
        filter.type = type;
      }

      const rawPage = Number(request.query.page ?? 1);
      const rawLimit = Number(request.query.limit ?? 20);
      const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
      const limit =
        Number.isInteger(rawLimit) && rawLimit > 0
          ? Math.min(rawLimit, 100)
          : 20;
      const skip = (page - 1) * limit;

      const [movements, total] = await Promise.all([
        StockMovement.find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        StockMovement.countDocuments(filter),
      ]);

      response.status(200).json({
        movements,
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

inventoryRouter.get(
  "/low-stock",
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

      const rawThreshold =
        typeof request.query.threshold === "string"
          ? Number(request.query.threshold)
          : undefined;

      if (
        rawThreshold !== undefined &&
        (!Number.isFinite(rawThreshold) || rawThreshold < 0)
      ) {
        response.status(400).json({ error: "Invalid threshold filter" });
        return;
      }

      const filter: Record<string, unknown> =
        rawThreshold !== undefined
          ? { shopId, quantity: { $gt: 0, $lte: rawThreshold } }
          : {
              shopId,
              quantity: { $gt: 0 },
              $expr: { $lte: ["$quantity", "$reorderLevel"] },
            };

      const items = await Inventory.find(filter).sort({ quantity: 1 }).lean();

      response.status(200).json({ items, count: items.length });
    } catch (error) {
      next(error);
    }
  }
);

inventoryRouter.get(
  "/out-of-stock",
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

      const items = await Inventory.find({ shopId, quantity: { $lte: 0 } })
        .sort({ updatedAt: -1 })
        .lean();

      response.status(200).json({ items, count: items.length });
    } catch (error) {
      next(error);
    }
  }
);

inventoryRouter.post(
  "/initial",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = initialStockSchema.safeParse(request.body);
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

      const product = await Product.findOne({
        _id: parsed.data.productId,
        shopId,
        isArchived: false,
      }).lean();

      if (!product) {
        response.status(404).json({ error: "Product not found in this shop" });
        return;
      }

      const existing = await Inventory.findOne({
        shopId,
        productId: parsed.data.productId,
      }).lean();

      if (existing) {
        response
          .status(409)
          .json({ error: "Inventory already initialized for this product" });
        return;
      }

      const inventory = await Inventory.create({
        shopId,
        productId: parsed.data.productId,
        quantity: parsed.data.quantity,
        reorderLevel: parsed.data.reorderLevel ?? product.lowStockThreshold ?? 10,
        location: parsed.data.location ?? "",
        lastRestockedAt: parsed.data.quantity > 0 ? new Date() : null,
      });

      const movement = await StockMovement.create({
        shopId,
        productId: parsed.data.productId,
        inventoryId: inventory._id,
        type: StockMovementType.INITIAL,
        quantityChange: parsed.data.quantity,
        previousQuantity: 0,
        newQuantity: parsed.data.quantity,
        reason: "Initial stock setup",
        ...(request.user?.userId &&
        mongoose.Types.ObjectId.isValid(request.user.userId)
          ? { performedBy: request.user.userId }
          : {}),
      });

      response.status(201).json({
        inventory: inventory.toJSON(),
        movement: movement.toJSON(),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response
          .status(409)
          .json({ error: "Inventory already initialized for this product" });
        return;
      }
      next(error);
    }
  }
);

inventoryRouter.post(
  "/adjust",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = adjustStockSchema.safeParse(request.body);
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

      const current = await Inventory.findOne({
        shopId,
        productId: parsed.data.productId,
      }).lean();

      if (!current) {
        response
          .status(404)
          .json({ error: "Inventory record not found for this product" });
        return;
      }

      const previousQuantity = current.quantity;
      const newQuantity = previousQuantity + parsed.data.quantityChange;
      if (newQuantity < 0) {
        response.status(400).json({ error: "Insufficient stock for adjustment" });
        return;
      }

      const updateFields: Record<string, unknown> = { quantity: newQuantity };
      if (parsed.data.quantityChange > 0) {
        updateFields.lastRestockedAt = new Date();
      }

      const inventory = await Inventory.findOneAndUpdate(
        { _id: current._id, shopId },
        { $set: updateFields },
        { new: true, runValidators: true }
      ).lean();

      const movement = await StockMovement.create({
        shopId,
        productId: parsed.data.productId,
        inventoryId: current._id,
        type: parsed.data.type ?? StockMovementType.ADJUSTMENT,
        quantityChange: parsed.data.quantityChange,
        previousQuantity,
        newQuantity,
        reason: parsed.data.reason ?? "",
        ...(parsed.data.referenceId ? { referenceId: parsed.data.referenceId } : {}),
        ...(request.user?.userId &&
        mongoose.Types.ObjectId.isValid(request.user.userId)
          ? { performedBy: request.user.userId }
          : {}),
      });

      response.status(200).json({
        inventory,
        movement: movement.toJSON(),
      });
    } catch (error) {
      next(error);
    }
  }
);

export default inventoryRouter;
