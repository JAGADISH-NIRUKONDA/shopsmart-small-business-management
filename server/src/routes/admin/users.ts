import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import {
  authenticateJwt,
  requireRole,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import { User, UserRole } from "../../models/User.js";
import { ROLE_PERMISSIONS } from "../../utils/permissions.js";

const VALID_PERMISSIONS = new Set<string>(
  Object.values(ROLE_PERMISSIONS)
    .flat()
    .filter((permission) => permission !== "*")
);

const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: z
    .enum(
      Object.values(UserRole) as [
        (typeof UserRole)[keyof typeof UserRole],
        ...(typeof UserRole)[keyof typeof UserRole][],
      ]
    )
    .optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((val) => val === "true")
    .optional(),
});

const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
});

const updateUserRoleSchema = z.object({
  role: z.enum(
    Object.values(UserRole) as [
      (typeof UserRole)[keyof typeof UserRole],
      ...(typeof UserRole)[keyof typeof UserRole][],
    ]
  ),
  permissions: z
    .array(z.string().trim().min(1))
    .refine(
      (items) => items.every((item) => VALID_PERMISSIONS.has(item)),
      "One or more permissions are not supported"
    )
    .optional(),
});

const adminUsersRouter = Router();

adminUsersRouter.use(authenticateJwt, requireRole(UserRole.SUPER_ADMIN));

adminUsersRouter.get(
  "/",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = listUsersQuerySchema.safeParse(request.query);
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

      const { page, limit, role, isActive } = parsed.data;
      const filter: Record<string, unknown> = {};
      if (role !== undefined) {
        filter.role = role;
      }
      if (isActive !== undefined) {
        filter.isActive = isActive;
      }

      const skip = (page - 1) * limit;

      const [users, total] = await Promise.all([
        User.find(filter)
          .select(
            "name email phone role permissions shopId isActive isEmailVerified createdAt"
          )
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        User.countDocuments(filter),
      ]);

      response.status(200).json({
        users: users.map((user) => ({
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          ...(user.phone ? { phone: user.phone } : {}),
          role: user.role,
          permissions: user.permissions ?? [],
          ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
          isActive: user.isActive,
          isEmailVerified: user.isEmailVerified,
          createdAt: user.createdAt,
        })),
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit) || 1,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

adminUsersRouter.patch(
  "/:userId/status",
  async (
    request: AuthenticatedRequest,
    response: Response,
    next: NextFunction
  ) => {
    try {
      const userId = String(request.params.userId ?? "");
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        response.status(400).json({ error: "Invalid user ID" });
        return;
      }

      const parsed = updateUserStatusSchema.safeParse(request.body);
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

      if (request.user?.userId === userId && !parsed.data.isActive) {
        response
          .status(400)
          .json({ error: "You cannot deactivate your own account" });
        return;
      }

      const user = await User.findByIdAndUpdate(
        userId,
        { $set: { isActive: parsed.data.isActive } },
        { new: true, runValidators: true }
      )
        .select(
          "name email phone role permissions shopId isActive isEmailVerified createdAt"
        )
        .lean();

      if (!user) {
        response.status(404).json({ error: "User not found" });
        return;
      }

      response.status(200).json({
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          ...(user.phone ? { phone: user.phone } : {}),
          role: user.role,
          permissions: user.permissions ?? [],
          ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
          isActive: user.isActive,
          isEmailVerified: user.isEmailVerified,
          createdAt: user.createdAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

adminUsersRouter.patch(
  "/:userId/role",
  async (
    request: AuthenticatedRequest,
    response: Response,
    next: NextFunction
  ) => {
    try {
      const userId = String(request.params.userId ?? "");
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        response.status(400).json({ error: "Invalid user ID" });
        return;
      }

      const parsed = updateUserRoleSchema.safeParse(request.body);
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

      if (parsed.data.role === UserRole.SUPER_ADMIN) {
        response
          .status(403)
          .json({ error: "Cannot assign SUPER_ADMIN role" });
        return;
      }

      if (request.user?.userId === userId) {
        response.status(400).json({
          error: "You cannot modify your own role or permissions",
        });
        return;
      }

      const updateFields: Record<string, unknown> = {
        role: parsed.data.role,
      };
      if (parsed.data.permissions !== undefined) {
        updateFields.permissions = parsed.data.permissions;
      }

      const user = await User.findByIdAndUpdate(
        userId,
        { $set: updateFields },
        { new: true, runValidators: true }
      )
        .select(
          "name email phone role permissions shopId isActive isEmailVerified createdAt"
        )
        .lean();

      if (!user) {
        response.status(404).json({ error: "User not found" });
        return;
      }

      response.status(200).json({
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          ...(user.phone ? { phone: user.phone } : {}),
          role: user.role,
          permissions: user.permissions ?? [],
          ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
          isActive: user.isActive,
          isEmailVerified: user.isEmailVerified,
          createdAt: user.createdAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default adminUsersRouter;
