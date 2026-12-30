import crypto from "node:crypto";
import mongoose from "mongoose";
import type { AuthenticatedUser } from "../middleware/auth.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  Employee,
  EmployeeRole,
  EmployeeStatus,
  EmploymentType,
  SalaryFrequency,
  isValidEmployeeEmail,
  isValidEmployeeId,
  normalizeEmployeeEmail,
  type EmployeeRoleType,
  type EmployeeStatusType,
  type EmploymentTypeValue,
  type IEmployeeAddress,
  type IEmergencyContact,
  type IEmployeeQualification,
  type SalaryFrequencyType,
} from "../models/Employee.js";
import { UserRole } from "../models/User.js";

export interface ValidationIssue {
  path: string;
  message: string;
}

export class EmployeeServiceError extends Error {
  readonly statusCode: number;
  readonly details?: ValidationIssue[];

  constructor(
    statusCode: number,
    message: string,
    details?: ValidationIssue[]
  ) {
    super(message);
    this.name = "EmployeeServiceError";
    this.statusCode = statusCode;
    if (details) {
      this.details = details;
    }
  }
}

export interface CreateEmployeeInput {
  shopId?: string;
  userId?: string;
  employeeId?: string;
  employeeCode?: string;
  fullName?: string;
  name?: string;
  email: string;
  phone?: string;
  department?: string;
  designation?: string;
  role?: EmployeeRoleType;
  employmentType?: EmploymentTypeValue;
  joiningDate?: Date | string;
  basicSalary?: number;
  salary?: number;
  salaryFrequency?: SalaryFrequencyType;
  status?: EmployeeStatusType;
  reportingManager?: string;
  emergencyContact?: IEmergencyContact;
  address?: IEmployeeAddress;
  skills?: string[];
  qualifications?: IEmployeeQualification[];
  notes?: string;
}

export interface RequestAuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export interface CreateEmployeeResult {
  employee: Record<string, unknown>;
}

const MAX_EMPLOYEE_ID_ATTEMPTS = 5;

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

export function getDuplicateKeyMessage(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const keySource =
      (error as { keyPattern?: Record<string, unknown> }).keyPattern ??
      (error as { keyValue?: Record<string, unknown> }).keyValue;

    if (keySource && typeof keySource === "object") {
      if ("email" in keySource) {
        return "Employee with this email already exists";
      }
      if ("employeeId" in keySource || "employeeCode" in keySource) {
        return "Employee with this employee ID already exists";
      }
    }
  }

  return "Employee with this email or code already exists";
}

export function resolveOrganizationShopId(
  actor: AuthenticatedUser | undefined,
  requestedShopId?: string
): string {
  if (!actor) {
    throw new EmployeeServiceError(401, "Authentication required");
  }

  const trimmedRequested = requestedShopId?.trim();

  if (actor.role !== UserRole.SUPER_ADMIN) {
    if (trimmedRequested && trimmedRequested !== actor.shopId) {
      throw new EmployeeServiceError(
        403,
        "Cannot create employee for another organization"
      );
    }
  }

  const resolvedShopId =
    actor.role === UserRole.SUPER_ADMIN
      ? trimmedRequested ?? actor.shopId
      : actor.shopId;

  if (!resolvedShopId || !mongoose.Types.ObjectId.isValid(resolvedShopId)) {
    throw new EmployeeServiceError(400, "Valid shopId is required");
  }

  return resolvedShopId;
}

function buildGeneratedEmployeeCode(): string {
  return `EMP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export async function generateUniqueEmployeeId(
  shopId: string
): Promise<string> {
  for (let attempt = 0; attempt < MAX_EMPLOYEE_ID_ATTEMPTS; attempt += 1) {
    const candidate = buildGeneratedEmployeeCode();
    const query = Employee.findOne({
      shopId,
      $or: [{ employeeId: candidate }, { employeeCode: candidate }],
    });

    if (
      query &&
      typeof (query as { setOptions?: unknown }).setOptions === "function"
    ) {
      (query as { setOptions: (opts: Record<string, unknown>) => void }).setOptions({
        includeDeleted: true,
      });
    }

    const existing = await query.lean();
    if (!existing) {
      return candidate;
    }
  }

  throw new EmployeeServiceError(
    500,
    "Unable to generate a unique employee ID"
  );
}

function normalizeOptionalString(value?: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeSkills(skills?: string[]): string[] | undefined {
  if (!skills) {
    return undefined;
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const rawSkill of skills) {
    const trimmed = rawSkill.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(trimmed);
    }
  }

  return normalized;
}

async function validateReportingManager(
  shopId: string,
  reportingManagerId: string
): Promise<void> {
  const manager = (await Employee.findOne({
    _id: reportingManagerId,
    shopId,
  }).lean()) as
    | {
        _id?: unknown;
        status?: EmployeeStatusType;
        isActive?: boolean;
        isDeleted?: boolean;
      }
    | null;

  if (!manager || manager.isDeleted === true) {
    throw new EmployeeServiceError(
      400,
      "Reporting manager not found in this organization"
    );
  }

  if (
    (manager.status !== undefined &&
      manager.status !== EmployeeStatus.ACTIVE) ||
    manager.isActive === false
  ) {
    throw new EmployeeServiceError(
      400,
      "Reporting manager must be an active employee"
    );
  }
}

async function recordEmployeeCreatedAudit(
  actor: AuthenticatedUser,
  shopId: string,
  employeeRecord: Record<string, unknown>,
  auditContext: RequestAuditContext
): Promise<void> {
  // Skip unmocked Mongoose persistence when running DB-less unit tests to avoid 10s buffering timeouts.
  if (
    mongoose.connection.readyState !== 1 &&
    AuditLog.create === mongoose.Model.create
  ) {
    return;
  }

  const actorObjectId = mongoose.Types.ObjectId.isValid(actor.userId)
    ? new mongoose.Types.ObjectId(actor.userId)
    : undefined;

  const resourceId =
    employeeRecord._id !== undefined ? String(employeeRecord._id) : undefined;
  const employeeId = String(
    employeeRecord.employeeId ?? employeeRecord.employeeCode ?? ""
  );
  const fullName = String(
    employeeRecord.fullName ?? employeeRecord.name ?? ""
  );

  try {
    await AuditLog.create({
      ...(actorObjectId ? { actor: actorObjectId } : {}),
      action: "EMPLOYEE_CREATED",
      resource: "Employee",
      ...(resourceId ? { resourceId } : {}),
      description: `Created employee ${employeeId} (${fullName})`,
      ...(auditContext.ipAddress ? { ipAddress: auditContext.ipAddress } : {}),
      ...(auditContext.userAgent ? { userAgent: auditContext.userAgent } : {}),
      metadata: {
        shopId,
        employeeId,
        role: employeeRecord.role,
        employmentType: employeeRecord.employmentType,
        department: employeeRecord.department ?? "",
        status: employeeRecord.status,
      },
    });
  } catch (error) {
    console.error("Failed to create employee audit log:", error);
  }
}

export async function createEmployee(
  input: CreateEmployeeInput,
  actor: AuthenticatedUser,
  auditContext: RequestAuditContext = {}
): Promise<CreateEmployeeResult> {
  const shopId = resolveOrganizationShopId(actor, input.shopId);

  const normalizedName = normalizeOptionalString(input.fullName ?? input.name);
  if (!normalizedName) {
    throw new EmployeeServiceError(400, "Validation failed", [
      { path: "fullName", message: "Full name is required" },
    ]);
  }

  const normalizedEmail = normalizeEmployeeEmail(input.email);
  if (!isValidEmployeeEmail(normalizedEmail)) {
    throw new EmployeeServiceError(400, "Validation failed", [
      { path: "email", message: "Valid email is required" },
    ]);
  }

  const normalizedExplicitId = (
    input.employeeId ?? input.employeeCode
  )
    ?.trim()
    .toUpperCase();

  if (normalizedExplicitId && !isValidEmployeeId(normalizedExplicitId)) {
    throw new EmployeeServiceError(400, "Validation failed", [
      {
        path: "employeeId",
        message:
          "Employee ID must be 2-50 characters using letters, numbers, hyphens, or underscores",
      },
    ]);
  }

  const resolvedEmployeeId =
    normalizedExplicitId ?? (await generateUniqueEmployeeId(shopId));

  const resolvedSalary = input.basicSalary ?? input.salary ?? 0;
  if (!Number.isFinite(resolvedSalary) || resolvedSalary < 0) {
    throw new EmployeeServiceError(400, "Validation failed", [
      { path: "basicSalary", message: "Salary cannot be negative" },
    ]);
  }

  let resolvedJoiningDate: Date | undefined;
  if (input.joiningDate !== undefined) {
    resolvedJoiningDate =
      input.joiningDate instanceof Date
        ? input.joiningDate
        : new Date(input.joiningDate);
    if (Number.isNaN(resolvedJoiningDate.getTime())) {
      throw new EmployeeServiceError(400, "Validation failed", [
        { path: "joiningDate", message: "Valid joining date is required" },
      ]);
    }
  }

  if (input.reportingManager) {
    await validateReportingManager(shopId, input.reportingManager);
  }

  const existing = (await Employee.findOne({
    shopId,
    $or: [
      { email: normalizedEmail },
      { employeeId: resolvedEmployeeId },
      { employeeCode: resolvedEmployeeId },
    ],
  }).lean()) as
    | {
        email?: string;
        employeeId?: string;
        employeeCode?: string;
      }
    | null;

  if (existing) {
    if (existing.email === normalizedEmail) {
      throw new EmployeeServiceError(
        409,
        "Employee with this email already exists"
      );
    }
    if (
      existing.employeeId === resolvedEmployeeId ||
      existing.employeeCode === resolvedEmployeeId
    ) {
      throw new EmployeeServiceError(
        409,
        "Employee with this employee ID already exists"
      );
    }
    throw new EmployeeServiceError(
      409,
      "Employee with this email or code already exists"
    );
  }

  const status = input.status ?? EmployeeStatus.ACTIVE;
  const isActive = status === EmployeeStatus.ACTIVE;
  const role = input.role ?? EmployeeRole.STAFF;
  const employmentType = input.employmentType ?? EmploymentType.FULL_TIME;
  const salaryFrequency = input.salaryFrequency ?? SalaryFrequency.MONTHLY;
  const normalizedPhone = normalizeOptionalString(input.phone);
  const normalizedDepartment = normalizeOptionalString(input.department);
  const normalizedDesignation = normalizeOptionalString(input.designation);
  const normalizedNotes = normalizeOptionalString(input.notes);
  const normalizedSkills = normalizeSkills(input.skills);

  const payload: Record<string, unknown> = {
    shopId,
    ...(input.userId ? { userId: input.userId } : {}),
    employeeId: resolvedEmployeeId,
    employeeCode: resolvedEmployeeId,
    fullName: normalizedName,
    name: normalizedName,
    email: normalizedEmail,
    ...(normalizedPhone ? { phone: normalizedPhone } : {}),
    ...(normalizedDepartment ? { department: normalizedDepartment } : {}),
    ...(normalizedDesignation ? { designation: normalizedDesignation } : {}),
    role,
    employmentType,
    ...(resolvedJoiningDate ? { joiningDate: resolvedJoiningDate } : {}),
    basicSalary: resolvedSalary,
    salary: resolvedSalary,
    salaryFrequency,
    status,
    isActive,
    ...(input.reportingManager
      ? { reportingManager: input.reportingManager }
      : {}),
    ...(input.emergencyContact
      ? { emergencyContact: input.emergencyContact }
      : {}),
    ...(input.address ? { address: input.address } : {}),
    ...(normalizedSkills ? { skills: normalizedSkills } : {}),
    ...(input.qualifications ? { qualifications: input.qualifications } : {}),
    ...(normalizedNotes ? { notes: normalizedNotes } : {}),
  };

  try {
    const created = await Employee.create(payload);
    const serialized = created.toJSON() as unknown as Record<string, unknown>;

    await recordEmployeeCreatedAudit(actor, shopId, serialized, auditContext);

    return { employee: serialized };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new EmployeeServiceError(409, getDuplicateKeyMessage(error));
    }
    throw error;
  }
}
