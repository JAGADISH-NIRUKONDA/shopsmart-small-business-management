import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import {
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUSES,
  EMPLOYEE_VALIDATION,
  EMPLOYMENT_TYPES,
  SALARY_FREQUENCIES,
  isValidEmployeeEmail,
  isValidEmployeeId,
  isValidEmployeePhone,
  type EmployeeRoleType,
  type EmployeeStatusType,
  type EmploymentTypeValue,
  type SalaryFrequencyType,
} from "../models/Employee.js";
import {
  ALLOWED_EMPLOYEE_SORT_FIELDS,
  DEFAULT_EMPLOYEE_LIMIT,
  DEFAULT_EMPLOYEE_PAGE,
  EmployeeServiceError,
  MAX_EMPLOYEE_PAGE_SIZE,
  assertActiveEmployeeAccess,
  createEmployee,
  getEmployeeById,
  listEmployees,
  updateEmployee,
  updateEmployeeStatus,
  type EmployeeSortField,
  type SortOrder,
} from "../services/employeeService.js";

const objectIdSchema = z
  .string()
  .trim()
  .refine(
    (value) => mongoose.Types.ObjectId.isValid(value),
    "Invalid ObjectId"
  );

const employeeIdSchema = z
  .string()
  .trim()
  .refine(
    (value) => isValidEmployeeId(value),
    "Employee ID must be 2-50 characters using letters, numbers, hyphens, or underscores"
  );

const nameSchema = z
  .string()
  .trim()
  .min(
    EMPLOYEE_VALIDATION.MIN_NAME_LENGTH,
    "Full name must be at least 2 characters"
  )
  .max(
    EMPLOYEE_VALIDATION.MAX_NAME_LENGTH,
    "Full name cannot exceed 120 characters"
  );

const optionalPhoneSchema = z
  .string()
  .trim()
  .refine(
    (value) => isValidEmployeePhone(value),
    "Valid phone number is required"
  );

const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    (value) => value === "" || isValidEmployeeEmail(value),
    "Valid email is required"
  );

const salarySchema = z
  .number()
  .finite("Salary must be a finite number")
  .min(0, "Salary cannot be negative");

const joiningDateSchema = z
  .union([z.string().trim().min(1), z.date()])
  .refine((value) => {
    const parsed = value instanceof Date ? value : new Date(value);
    return !Number.isNaN(parsed.getTime());
  }, "Valid joining date is required");

const emergencyContactSchema = z.object({
  name: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_NAME_LENGTH)
    .optional(),
  relationship: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH)
    .optional(),
  phone: optionalPhoneSchema.optional(),
  email: optionalEmailSchema.optional(),
});

const addressSchema = z.object({
  street: z.string().trim().max(200).optional(),
  city: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH)
    .optional(),
  state: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH)
    .optional(),
  postalCode: z.string().trim().max(20).optional(),
  country: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH)
    .optional(),
});

const qualificationSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Qualification title is required")
    .max(EMPLOYEE_VALIDATION.MAX_NAME_LENGTH),
  institution: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_NAME_LENGTH)
    .optional(),
  fieldOfStudy: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH)
    .optional(),
  year: z
    .number()
    .int("Qualification year must be an integer")
    .min(
      EMPLOYEE_VALIDATION.MIN_QUALIFICATION_YEAR,
      "Qualification year is out of range"
    )
    .max(
      EMPLOYEE_VALIDATION.MAX_QUALIFICATION_YEAR,
      "Qualification year is out of range"
    )
    .optional(),
  credentialId: z
    .string()
    .trim()
    .max(EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH)
    .optional(),
});

export const createEmployeeRequestSchema = z
  .object({
    shopId: objectIdSchema.optional(),
    userId: objectIdSchema.optional(),
    employeeId: employeeIdSchema.optional(),
    employeeCode: employeeIdSchema.optional(),
    fullName: nameSchema.optional(),
    name: nameSchema.optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .refine(
        (value) => isValidEmployeeEmail(value),
        "Valid email is required"
      ),
    phone: optionalPhoneSchema.optional(),
    department: z
      .string()
      .trim()
      .min(2, "Department must be at least 2 characters")
      .max(
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Department cannot exceed 100 characters"
      )
      .optional(),
    designation: z
      .string()
      .trim()
      .min(2, "Designation must be at least 2 characters")
      .max(
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Designation cannot exceed 100 characters"
      )
      .optional(),
    role: z
      .enum(EMPLOYEE_ROLES as unknown as [EmployeeRoleType, ...EmployeeRoleType[]])
      .optional(),
    employmentType: z
      .enum(
        EMPLOYMENT_TYPES as unknown as [
          EmploymentTypeValue,
          ...EmploymentTypeValue[],
        ]
      )
      .optional(),
    joiningDate: joiningDateSchema.optional(),
    basicSalary: salarySchema.optional(),
    salary: salarySchema.optional(),
    salaryFrequency: z
      .enum(
        SALARY_FREQUENCIES as unknown as [
          SalaryFrequencyType,
          ...SalaryFrequencyType[],
        ]
      )
      .optional(),
    status: z
      .enum(
        EMPLOYEE_STATUSES as unknown as [
          EmployeeStatusType,
          ...EmployeeStatusType[],
        ]
      )
      .optional(),
    reportingManager: objectIdSchema.optional(),
    emergencyContact: emergencyContactSchema.optional(),
    address: addressSchema.optional(),
    skills: z.array(z.string().trim().min(1)).optional(),
    qualifications: z.array(qualificationSchema).optional(),
    notes: z
      .string()
      .trim()
      .max(
        EMPLOYEE_VALIDATION.MAX_NOTES_LENGTH,
        "Notes cannot exceed 2000 characters"
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.fullName && !data.name) {
      ctx.addIssue({
        code: "custom",
        path: ["fullName"],
        message: "Employee name is required",
      });
    }

    if (
      data.employeeId &&
      data.employeeCode &&
      data.employeeId.toUpperCase() !== data.employeeCode.toUpperCase()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["employeeId"],
        message: "employeeId and employeeCode must match when both are provided",
      });
    }

    if (
      data.basicSalary !== undefined &&
      data.salary !== undefined &&
      data.basicSalary !== data.salary
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["basicSalary"],
        message: "basicSalary and salary must match when both are provided",
      });
    }
  });

function handleEmployeeControllerError(
  error: unknown,
  response: Response,
  next: NextFunction
): void {
  if (error instanceof EmployeeServiceError) {
    response.status(error.statusCode).json({
      error: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    response.status(400).json({
      error: "Validation failed",
      details: Object.entries(error.errors).map(([path, err]) => ({
        path,
        message: err.message,
      })),
    });
    return;
  }

  next(error);
}

function optionalQueryNumber(min: number, max?: number) {
  return z
    .union([z.string(), z.number()])
    .transform((value) => (typeof value === "string" ? value.trim() : value))
    .refine(
      (value) => value !== "" && typeof value !== "boolean",
      "Must be a valid number"
    )
    .transform((value) => Number(value))
    .refine((value) => Number.isFinite(value), "Must be a valid finite number")
    .refine((value) => value >= min, `Must be at least ${min}`)
    .refine(
      (value) => max === undefined || value <= max,
      `Must be at most ${max}`
    );
}

function optionalQueryInt(min: number, max?: number) {
  return optionalQueryNumber(min, max).refine(
    (value) => Number.isInteger(value),
    "Must be a whole integer"
  );
}

function optionalUppercaseEnum<T extends string>(
  allowedValues: readonly T[],
  errorMessage: string
) {
  return z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine(
      (value): value is T => allowedValues.includes(value as T),
      errorMessage
    );
}

function parseQueryDate(raw: string, endOfDayIfDateOnly: boolean): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const normalized =
    endOfDayIfDateOnly && /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T23:59:59.999Z`
      : trimmed;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function findUnsafeQueryOperator(
  query: Record<string, unknown>
): string | null {
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith("$") || key.includes(".")) {
      return key;
    }
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return key;
    }
    if (Array.isArray(value)) {
      return key;
    }
  }
  return null;
}

export const listEmployeesQuerySchema = z
  .object({
    shopId: objectIdSchema.optional(),
    q: z
      .string()
      .trim()
      .max(100, "Search query cannot exceed 100 characters")
      .optional(),
    search: z
      .string()
      .trim()
      .max(100, "Search query cannot exceed 100 characters")
      .optional(),
    role: optionalUppercaseEnum<EmployeeRoleType>(
      EMPLOYEE_ROLES,
      "Invalid employee role filter"
    ).optional(),
    department: z
      .string()
      .trim()
      .min(1, "Department filter cannot be empty")
      .max(
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Department cannot exceed 100 characters"
      )
      .optional(),
    designation: z
      .string()
      .trim()
      .min(1, "Designation filter cannot be empty")
      .max(
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Designation cannot exceed 100 characters"
      )
      .optional(),
    employmentType: optionalUppercaseEnum<EmploymentTypeValue>(
      EMPLOYMENT_TYPES,
      "Invalid employment type filter"
    ).optional(),
    status: optionalUppercaseEnum<EmployeeStatusType>(
      EMPLOYEE_STATUSES,
      "Invalid employee status filter"
    ).optional(),
    isActive: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    minSalary: optionalQueryNumber(0).optional(),
    maxSalary: optionalQueryNumber(0).optional(),
    joinedFrom: z
      .string()
      .trim()
      .refine(
        (value) => parseQueryDate(value, false) !== null,
        "Valid joinedFrom date is required"
      )
      .optional(),
    joiningDateFrom: z
      .string()
      .trim()
      .refine(
        (value) => parseQueryDate(value, false) !== null,
        "Valid joiningDateFrom date is required"
      )
      .optional(),
    joinedTo: z
      .string()
      .trim()
      .refine(
        (value) => parseQueryDate(value, true) !== null,
        "Valid joinedTo date is required"
      )
      .optional(),
    joiningDateTo: z
      .string()
      .trim()
      .refine(
        (value) => parseQueryDate(value, true) !== null,
        "Valid joiningDateTo date is required"
      )
      .optional(),
    sortBy: z
      .enum(
        ALLOWED_EMPLOYEE_SORT_FIELDS as unknown as [
          EmployeeSortField,
          ...EmployeeSortField[],
        ]
      )
      .optional(),
    sortOrder: z
      .enum(["asc", "desc"] as [SortOrder, ...SortOrder[]])
      .optional(),
    page: optionalQueryInt(1).optional(),
    limit: optionalQueryInt(1, MAX_EMPLOYEE_PAGE_SIZE).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.minSalary !== undefined &&
      data.maxSalary !== undefined &&
      data.minSalary > data.maxSalary
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["minSalary"],
        message: "minSalary cannot be greater than maxSalary",
      });
    }

    const rawFrom = data.joinedFrom ?? data.joiningDateFrom;
    const rawTo = data.joinedTo ?? data.joiningDateTo;
    if (rawFrom && rawTo) {
      const fromDate = parseQueryDate(rawFrom, false);
      const toDate = parseQueryDate(rawTo, true);
      if (fromDate && toDate && fromDate > toDate) {
        ctx.addIssue({
          code: "custom",
          path: ["joinedFrom"],
          message: "joinedFrom cannot be after joinedTo",
        });
      }
    }
  });

export async function listEmployeesController(
  request: Request,
  response: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!request.user) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }

    const unsafeParam = findUnsafeQueryOperator(
      request.query as Record<string, unknown>
    );
    if (unsafeParam) {
      response.status(400).json({
        error: "Validation failed",
        details: [
          {
            path: unsafeParam,
            message: "Unsafe or unsupported query operator",
          },
        ],
      });
      return;
    }

    const parsed = listEmployeesQuerySchema.safeParse(request.query);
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

    const data = parsed.data;
    const rawFrom = data.joinedFrom ?? data.joiningDateFrom;
    const rawTo = data.joinedTo ?? data.joiningDateTo;

    const result = await listEmployees(
      {
        shopId: data.shopId,
        q: data.q ?? data.search,
        role: data.role,
        department: data.department,
        designation: data.designation,
        employmentType: data.employmentType,
        status: data.status,
        isActive: data.isActive,
        minSalary: data.minSalary,
        maxSalary: data.maxSalary,
        joinedFrom: rawFrom ? parseQueryDate(rawFrom, false) ?? undefined : undefined,
        joinedTo: rawTo ? parseQueryDate(rawTo, true) ?? undefined : undefined,
        sortBy: data.sortBy,
        sortOrder: data.sortOrder,
        page: data.page ?? DEFAULT_EMPLOYEE_PAGE,
        limit: data.limit ?? DEFAULT_EMPLOYEE_LIMIT,
      },
      request.user
    );

    response.status(200).json(result);
  } catch (error) {
    handleEmployeeControllerError(error, response, next);
  }
}

export const PROTECTED_EMPLOYEE_UPDATE_FIELDS: ReadonlySet<string> = new Set([
  "_id",
  "id",
  "shopId",
  "employeeId",
  "employeeCode",
  "userId",
  "isDeleted",
  "deletedAt",
  "deletedBy",
  "createdAt",
  "updatedAt",
  "status",
  "isActive",
  "role",
]);

export const updateEmployeeRequestSchema = z
  .object({
    fullName: nameSchema.optional(),
    name: nameSchema.optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .refine(
        (value) => isValidEmployeeEmail(value),
        "Valid email is required"
      )
      .optional(),
    phone: optionalPhoneSchema.optional(),
    department: z
      .string()
      .trim()
      .min(2, "Department must be at least 2 characters")
      .max(
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Department cannot exceed 100 characters"
      )
      .optional(),
    designation: z
      .string()
      .trim()
      .min(2, "Designation must be at least 2 characters")
      .max(
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Designation cannot exceed 100 characters"
      )
      .optional(),
    employmentType: z
      .enum(
        EMPLOYMENT_TYPES as unknown as [
          EmploymentTypeValue,
          ...EmploymentTypeValue[],
        ]
      )
      .optional(),
    joiningDate: joiningDateSchema.optional(),
    basicSalary: salarySchema.optional(),
    salary: salarySchema.optional(),
    salaryFrequency: z
      .enum(
        SALARY_FREQUENCIES as unknown as [
          SalaryFrequencyType,
          ...SalaryFrequencyType[],
        ]
      )
      .optional(),
    reportingManager: objectIdSchema.nullable().optional(),
    emergencyContact: emergencyContactSchema.optional(),
    address: addressSchema.optional(),
    skills: z.array(z.string().trim().min(1)).optional(),
    qualifications: z.array(qualificationSchema).optional(),
    notes: z
      .string()
      .trim()
      .max(
        EMPLOYEE_VALIDATION.MAX_NOTES_LENGTH,
        "Notes cannot exceed 2000 characters"
      )
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Object.keys(data).length === 0) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "At least one field is required to update",
      });
    }

    if (
      data.fullName !== undefined &&
      data.name !== undefined &&
      data.fullName !== data.name
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["fullName"],
        message: "fullName and name must match when both are provided",
      });
    }

    if (
      data.basicSalary !== undefined &&
      data.salary !== undefined &&
      data.basicSalary !== data.salary
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["basicSalary"],
        message: "basicSalary and salary must match when both are provided",
      });
    }
  });

function validateIdAndShopQuery(
  request: Request,
  response: Response
): { id: string; queryShopId?: string } | null {
  if (!request.user) {
    response.status(401).json({ error: "Authentication required" });
    return null;
  }

  const id = String(request.params.id ?? "").trim();
  if (!mongoose.Types.ObjectId.isValid(id)) {
    response.status(400).json({ error: "Invalid employee id" });
    return null;
  }

  const unsafeParam = findUnsafeQueryOperator(
    request.query as Record<string, unknown>
  );
  if (unsafeParam) {
    response.status(400).json({
      error: "Validation failed",
      details: [
        {
          path: unsafeParam,
          message: "Unsafe or unsupported query operator",
        },
      ],
    });
    return null;
  }

  const queryShopId =
    typeof request.query.shopId === "string"
      ? request.query.shopId.trim()
      : undefined;

  if (
    queryShopId !== undefined &&
    !mongoose.Types.ObjectId.isValid(queryShopId)
  ) {
    response.status(400).json({ error: "Valid shopId is required" });
    return null;
  }

  return { id, queryShopId };
}

export async function getEmployeeDetailsController(
  request: Request,
  response: Response,
  next: NextFunction
): Promise<void> {
  try {
    const context = validateIdAndShopQuery(request, response);
    if (!context || !request.user) {
      return;
    }

    const result = await getEmployeeById(
      context.id,
      request.user,
      context.queryShopId
    );
    response.status(200).json(result);
  } catch (error) {
    handleEmployeeControllerError(error, response, next);
  }
}

export async function updateEmployeeController(
  request: Request,
  response: Response,
  next: NextFunction
): Promise<void> {
  try {
    const context = validateIdAndShopQuery(request, response);
    if (!context || !request.user) {
      return;
    }

    const rawBody = request.body;
    if (
      typeof rawBody !== "object" ||
      rawBody === null ||
      Array.isArray(rawBody)
    ) {
      response.status(400).json({
        error: "Validation failed",
        details: [{ path: "", message: "Request body must be a JSON object" }],
      });
      return;
    }

    const protectedAttempts = Object.keys(
      rawBody as Record<string, unknown>
    ).filter((key) => PROTECTED_EMPLOYEE_UPDATE_FIELDS.has(key));

    if (protectedAttempts.length > 0) {
      response.status(400).json({
        error: "Validation failed",
        details: protectedAttempts.map((field) => ({
          path: field,
          message: `Protected field '${field}' cannot be modified via this endpoint`,
        })),
      });
      return;
    }

    const parsed = updateEmployeeRequestSchema.safeParse(rawBody);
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

    const result = await updateEmployee(
      context.id,
      parsed.data,
      request.user,
      context.queryShopId,
      {
        ipAddress: request.ip,
        userAgent: request.get("user-agent"),
      }
    );

    response.status(200).json({
      message: "Employee updated successfully",
      employee: result.employee,
      changes: result.changes,
      updatedAt: result.updatedAt,
      updatedBy: result.updatedBy,
    });
  } catch (error) {
    handleEmployeeControllerError(error, response, next);
  }
}

export const updateEmployeeStatusRequestSchema = z
  .object({
    status: optionalUppercaseEnum<EmployeeStatusType>(
      EMPLOYEE_STATUSES,
      "Invalid employee status"
    ).optional(),
    isActive: z.boolean().optional(),
    reason: z
      .string()
      .trim()
      .max(
        EMPLOYEE_VALIDATION.MAX_STATUS_REASON_LENGTH,
        "Status reason cannot exceed 500 characters"
      )
      .optional(),
    effectiveDate: z
      .union([z.string().trim().min(1), z.date()])
      .refine((value) => {
        const parsed = value instanceof Date ? value : new Date(value);
        return !Number.isNaN(parsed.getTime());
      }, "Valid effectiveDate is required")
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === undefined && data.isActive === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Target employment status or isActive flag is required",
      });
      return;
    }

    const targetStatus: EmployeeStatusType =
      data.status ?? (data.isActive ? "ACTIVE" : "INACTIVE");

    if (
      data.status !== undefined &&
      data.isActive !== undefined &&
      data.isActive !== (data.status === "ACTIVE")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["isActive"],
        message: "isActive conflicts with the specified employment status",
      });
    }

    if (targetStatus === "INACTIVE" || targetStatus === "SUSPENDED") {
      const trimmedReason = data.reason?.trim() ?? "";
      if (trimmedReason.length < EMPLOYEE_VALIDATION.MIN_STATUS_REASON_LENGTH) {
        ctx.addIssue({
          code: "custom",
          path: ["reason"],
          message: `Reason of at least ${EMPLOYEE_VALIDATION.MIN_STATUS_REASON_LENGTH} characters is required when setting status to ${targetStatus}`,
        });
      }
    }
  });

export async function requireActiveEmployee(
  request: Request,
  response: Response,
  next: NextFunction
): Promise<void> {
  try {
    await assertActiveEmployeeAccess(request.user);
    next();
  } catch (error) {
    handleEmployeeControllerError(error, response, next);
  }
}

export async function updateEmployeeStatusController(
  request: Request,
  response: Response,
  next: NextFunction
): Promise<void> {
  try {
    const context = validateIdAndShopQuery(request, response);
    if (!context || !request.user) {
      return;
    }

    const parsed = updateEmployeeStatusRequestSchema.safeParse(request.body);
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

    const result = await updateEmployeeStatus(
      context.id,
      parsed.data,
      request.user,
      context.queryShopId,
      {
        ipAddress: request.ip,
        userAgent: request.get("user-agent"),
      }
    );

    response.status(200).json(result);
  } catch (error) {
    handleEmployeeControllerError(error, response, next);
  }
}

export async function createEmployeeController(
  request: Request,
  response: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!request.user) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }

    const parsed = createEmployeeRequestSchema.safeParse(request.body);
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

    const result = await createEmployee(parsed.data, request.user, {
      ipAddress: request.ip,
      userAgent: request.get("user-agent"),
    });

    response.status(201).json({
      message: "Employee created successfully",
      employee: result.employee,
    });
  } catch (error) {
    handleEmployeeControllerError(error, response, next);
  }
}
