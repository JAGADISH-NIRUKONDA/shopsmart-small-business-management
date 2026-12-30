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
  EmployeeServiceError,
  createEmployee,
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
}
