import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt } from "../middleware/auth.js";
import {
  Employee,
  EmployeeRole,
  type EmployeeRoleType,
} from "../models/Employee.js";
import { UserRole } from "../models/User.js";

const objectIdSchema = z
  .string()
  .trim()
  .refine((value) => mongoose.Types.ObjectId.isValid(value), "Invalid ObjectId");

const createEmployeeSchema = z.object({
  shopId: objectIdSchema.optional(),
  userId: objectIdSchema.optional(),
  employeeCode: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1, "Employee name is required"),
  email: z.string().trim().toLowerCase().email("Valid email is required"),
  phone: z.string().trim().optional(),
  designation: z.string().trim().optional(),
  department: z.string().trim().optional(),
  role: z
    .enum(
      Object.values(EmployeeRole) as [EmployeeRoleType, ...EmployeeRoleType[]]
    )
    .optional(),
  salary: z.number().finite().min(0, "Salary cannot be negative").optional(),
  joiningDate: z.string().datetime().or(z.string().date()).optional(),
  notes: z.string().trim().optional(),
});

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function generateEmployeeCode(): string {
  return `EMP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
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

const employeesRouter = Router();

employeesRouter.use(authenticateJwt);

employeesRouter.post(
  "/",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = createEmployeeSchema.safeParse(request.body);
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

      const employeeCode = (
        parsed.data.employeeCode ?? generateEmployeeCode()
      ).toUpperCase();

      const existing = await Employee.findOne({
        shopId,
        $or: [{ email: parsed.data.email }, { employeeCode }],
      }).lean();

      if (existing) {
        response.status(409).json({
          error: "Employee with this email or code already exists",
        });
        return;
      }

      const employee = await Employee.create({
        ...parsed.data,
        shopId,
        employeeCode,
        role: parsed.data.role ?? EmployeeRole.STAFF,
        ...(parsed.data.joiningDate
          ? { joiningDate: new Date(parsed.data.joiningDate) }
          : {}),
      });

      response.status(201).json({ employee: employee.toJSON() });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        response.status(409).json({
          error: "Employee with this email or code already exists",
        });
        return;
      }
      next(error);
    }
  }
);

export default employeesRouter;
