import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt, type AuthenticatedRequest } from "../middleware/auth.js";
import { authRateLimiter } from "../middleware/rateLimit.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { User, UserRole } from "../models/User.js";
import { signAccessToken } from "../utils/jwt.js";
import {
  generateRefreshToken,
  getRefreshTokenExpiresAt,
  hashRefreshToken,
} from "../utils/refreshToken.js";

const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().toLowerCase().email("Valid email is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().trim().min(1).optional(),
  role: z.enum([UserRole.SHOP_OWNER, UserRole.EMPLOYEE, UserRole.CUSTOMER], {
    error: "Role must be SHOP_OWNER, EMPLOYEE, or CUSTOMER",
  }),
  shopId: z
    .string()
    .trim()
    .refine(
      (value) => mongoose.Types.ObjectId.isValid(value),
      "Valid shopId is required"
    ),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(1, "Refresh token is required"),
});

const logoutSchema = z.object({
  refreshToken: z.string().trim().min(1).optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email is required"),
});

const resetPasswordSchema = z.object({
  resetToken: z.string().trim().min(1, "Reset token is required"),
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
});

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1, "Name cannot be empty").optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[+\d][\d\s\-()]{5,19}$/, "Valid phone number is required")
      .optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.phone !== undefined,
    "At least one of name or phone must be provided"
  );

const authRouter = Router();

authRouter.post(
  "/register",
  authRateLimiter,
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = registerSchema.safeParse(request.body);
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

      const { name, email, password, phone, role, shopId } = parsed.data;

      const existingUser = await User.findOne({ email }).lean();
      if (existingUser) {
        response.status(409).json({ error: "Email is already registered" });
        return;
      }

      const passwordHash = await bcrypt.hash(password, 10);

      const user = await User.create({
        name,
        email,
        passwordHash,
        phone,
        role,
        shopId,
      });

      response.status(201).json({
        user: user.toJSON(),
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: number }).code === 11000
      ) {
        response.status(409).json({ error: "Email is already registered" });
        return;
      }

      next(error);
    }
  }
);

authRouter.post(
  "/login",
  authRateLimiter,
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.safeParse(request.body);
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

      const { email, password } = parsed.data;

      const user = await User.findOne({ email }).select("+passwordHash");
      if (!user || !user.isActive) {
        response.status(401).json({ error: "Invalid email or password" });
        return;
      }

      const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
      if (!isPasswordValid) {
        response.status(401).json({ error: "Invalid email or password" });
        return;
      }

      const token = signAccessToken({
        userId: user._id.toString(),
        role: user.role,
        ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
      });

      const refreshToken = generateRefreshToken();
      await RefreshToken.create({
        userId: user._id,
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: getRefreshTokenExpiresAt(),
      });

      response.status(200).json({
        token,
        refreshToken,
        user: user.toJSON(),
      });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.post(
  "/refresh",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = refreshSchema.safeParse(request.body);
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

      const incomingHash = hashRefreshToken(parsed.data.refreshToken);
      const storedToken = await RefreshToken.findOne({
        tokenHash: incomingHash,
      });

      if (!storedToken) {
        response.status(401).json({ error: "Invalid refresh token" });
        return;
      }

      if (storedToken.revokedAt) {
        response.status(401).json({ error: "Refresh token has been revoked" });
        return;
      }

      if (storedToken.expiresAt <= new Date()) {
        response.status(401).json({ error: "Refresh token has expired" });
        return;
      }

      const user = await User.findById(storedToken.userId);
      if (!user || !user.isActive) {
        response.status(401).json({ error: "Invalid refresh token" });
        return;
      }

      storedToken.revokedAt = new Date();
      await storedToken.save();

      const newRefreshToken = generateRefreshToken();
      await RefreshToken.create({
        userId: user._id,
        tokenHash: hashRefreshToken(newRefreshToken),
        expiresAt: getRefreshTokenExpiresAt(),
      });

      const token = signAccessToken({
        userId: user._id.toString(),
        role: user.role,
        ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
      });

      response.status(200).json({
        token,
        refreshToken: newRefreshToken,
      });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.post(
  "/logout",
  authenticateJwt,
  async (request: AuthenticatedRequest, response: Response, next: NextFunction) => {
    try {
      const parsed = logoutSchema.safeParse(request.body ?? {});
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

      const userId = request.user?.userId;
      if (!userId) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const filter: Record<string, unknown> = {
        userId,
        revokedAt: { $exists: false },
      };

      if (parsed.data.refreshToken) {
        filter.tokenHash = hashRefreshToken(parsed.data.refreshToken);
      }

      await RefreshToken.updateMany(filter, {
        $set: { revokedAt: new Date() },
      });

      response.status(200).json({ message: "Logged out successfully" });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.post(
  "/forgot-password",
  authRateLimiter,
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = forgotPasswordSchema.safeParse(request.body);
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

      const { email } = parsed.data;
      const user = await User.findOne({ email });

      if (user && user.isActive) {
        const rawToken = crypto.randomBytes(32).toString("hex");
        const tokenHash = crypto
          .createHash("sha256")
          .update(rawToken)
          .digest("hex");

        user.passwordResetTokenHash = tokenHash;
        user.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
        await user.save();
      }

      response.status(200).json({
        message:
          "If an account with that email exists, a password reset link has been sent.",
      });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.post(
  "/reset-password",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = resetPasswordSchema.safeParse(request.body);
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

      const { resetToken, newPassword } = parsed.data;
      const tokenHash = crypto
        .createHash("sha256")
        .update(resetToken)
        .digest("hex");

      const user = await User.findOne({ passwordResetTokenHash: tokenHash }).select(
        "+passwordResetTokenHash +passwordResetExpiresAt"
      );

      if (
        !user ||
        !user.passwordResetExpiresAt ||
        user.passwordResetExpiresAt <= new Date()
      ) {
        response.status(400).json({ error: "Invalid or expired reset token" });
        return;
      }

      user.passwordHash = await bcrypt.hash(newPassword, 10);
      user.passwordResetTokenHash = undefined;
      user.passwordResetExpiresAt = undefined;
      await user.save();

      response.status(200).json({
        message: "Password has been reset successfully",
      });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.get(
  "/profile",
  authenticateJwt,
  async (request: AuthenticatedRequest, response: Response, next: NextFunction) => {
    try {
      const userId = request.user?.userId;
      if (!userId) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const user = await User.findById(userId);
      if (!user) {
        response.status(404).json({ error: "User not found" });
        return;
      }

      response.status(200).json({
        user: {
          userId: user._id.toString(),
          name: user.name,
          email: user.email,
          ...(user.phone ? { phone: user.phone } : {}),
          role: user.role,
          ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.patch(
  "/profile",
  authenticateJwt,
  async (request: AuthenticatedRequest, response: Response, next: NextFunction) => {
    try {
      const parsed = updateProfileSchema.safeParse(request.body);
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

      const userId = request.user?.userId;
      if (!userId) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const user = await User.findById(userId);
      if (!user) {
        response.status(404).json({ error: "User not found" });
        return;
      }

      if (parsed.data.name !== undefined) {
        user.name = parsed.data.name;
      }
      if (parsed.data.phone !== undefined) {
        user.phone = parsed.data.phone;
      }

      await user.save();

      response.status(200).json({
        user: {
          userId: user._id.toString(),
          name: user.name,
          email: user.email,
          ...(user.phone ? { phone: user.phone } : {}),
          role: user.role,
          ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default authRouter;
