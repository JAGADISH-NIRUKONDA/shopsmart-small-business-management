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
import { User, UserRole } from "../models/User.js";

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

const updateEmployeeSchema = createEmployeeSchema
  .omit({ shopId: true })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required to update",
  });

const updateEmployeeStatusSchema = z.object({
  isActive: z.boolean(),
});

const assignEmployeeRoleSchema = z.object({
  role: z.enum(
    Object.values(EmployeeRole) as [EmployeeRoleType, ...EmployeeRoleType[]]
  ),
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

employeesRouter.get(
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

      if (typeof request.query.role === "string") {
        const role = request.query.role.trim().toUpperCase();
        if (!Object.values(EmployeeRole).includes(role as EmployeeRoleType)) {
          response.status(400).json({ error: "Invalid employee role filter" });
          return;
        }
        filter.role = role;
      }

      if (request.query.isActive === "true" || request.query.isActive === "false") {
        filter.isActive = request.query.isActive === "true";
      }

      if (typeof request.query.q === "string" && request.query.q.trim()) {
        const escaped = request.query.q
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const pattern = new RegExp(escaped, "i");
        filter.$or = [
          { name: pattern },
          { email: pattern },
          { employeeCode: pattern },
        ];
      }

      const rawPage = Number(request.query.page ?? 1);
      const rawLimit = Number(request.query.limit ?? 20);
      const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
      const limit =
        Number.isInteger(rawLimit) && rawLimit > 0
          ? Math.min(rawLimit, 100)
          : 20;
      const skip = (page - 1) * limit;

      const [employees, total] = await Promise.all([
        Employee.find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Employee.countDocuments(filter),
      ]);

      response.status(200).json({
        employees,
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

employeesRouter.get(
  "/:id",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid employee id" });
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

      const employee = await Employee.findOne({ _id: id, shopId }).lean();
      if (!employee) {
        response.status(404).json({ error: "Employee not found" });
        return;
      }

      response.status(200).json({ employee });
    } catch (error) {
      next(error);
    }
  }
);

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

employeesRouter.patch(
  "/:id",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid employee id" });
        return;
      }

      const parsed = updateEmployeeSchema.safeParse(request.body);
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
      if (parsed.data.employeeCode) {
        updates.employeeCode = parsed.data.employeeCode.toUpperCase();
      }
      if (parsed.data.joiningDate) {
        updates.joiningDate = new Date(parsed.data.joiningDate);
      }

      const employee = await Employee.findOneAndUpdate(
        { _id: id, shopId },
        { $set: updates },
        { new: true, runValidators: true }
      ).lean();

      if (!employee) {
        response.status(404).json({ error: "Employee not found" });
        return;
      }

      response.status(200).json({ employee });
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

employeesRouter.patch(
  "/:id/status",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid employee id" });
        return;
      }

      const parsed = updateEmployeeStatusSchema.safeParse(request.body);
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

      const employee = await Employee.findOneAndUpdate(
        { _id: id, shopId },
        { $set: { isActive: parsed.data.isActive } },
        { new: true }
      ).lean();

      if (!employee) {
        response.status(404).json({ error: "Employee not found" });
        return;
      }

      response.status(200).json({
        message: parsed.data.isActive
          ? "Employee activated"
          : "Employee deactivated",
        employee,
      });
    } catch (error) {
      next(error);
    }
  }
);

employeesRouter.patch(
  "/:id/role",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const id = String(request.params.id ?? "").trim();
      if (!mongoose.Types.ObjectId.isValid(id)) {
        response.status(400).json({ error: "Invalid employee id" });
        return;
      }

      const parsed = assignEmployeeRoleSchema.safeParse(request.body);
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

      const employee = await Employee.findOneAndUpdate(
        { _id: id, shopId },
        { $set: { role: parsed.data.role } },
        { new: true, runValidators: true }
      ).lean();

      if (!employee) {
        response.status(404).json({ error: "Employee not found" });
        return;
      }

      let syncedUser = false;
      if (employee.userId) {
        const updatedUser = await User.findOneAndUpdate(
          { _id: employee.userId, shopId },
          { $set: { role: parsed.data.role } },
          { new: true }
        ).lean();
        syncedUser = Boolean(updatedUser);
      }

      response.status(200).json({
        message: "Employee role updated",
        employee,
        syncedUser,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default employeesRouter;
