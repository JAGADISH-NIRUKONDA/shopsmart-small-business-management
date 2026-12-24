import bcrypt from "bcryptjs";
import { Router, type NextFunction, type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { z } from "zod";
import { User, UserRole } from "../models/User.js";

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

const authRouter = Router();

authRouter.post(
  "/register",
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

      const jwtSecret = process.env.JWT_SECRET;
      if (!jwtSecret) {
        throw new Error("JWT_SECRET is not configured");
      }

      const token = jwt.sign(
        {
          userId: user._id.toString(),
          role: user.role,
          ...(user.shopId ? { shopId: user.shopId.toString() } : {}),
        },
        jwtSecret,
        {
          expiresIn: (process.env.JWT_EXPIRES_IN ??
            "1d") as jwt.SignOptions["expiresIn"],
        }
      );

      response.status(200).json({
        token,
        user: user.toJSON(),
      });
    } catch (error) {
      next(error);
    }
  }
);

export default authRouter;
