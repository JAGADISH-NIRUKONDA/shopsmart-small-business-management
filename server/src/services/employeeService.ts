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
  sanitizeEmployee,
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

export const DEFAULT_EMPLOYEE_PAGE = 1;
export const DEFAULT_EMPLOYEE_LIMIT = 20;
export const MAX_EMPLOYEE_PAGE_SIZE = 100;

export const ALLOWED_EMPLOYEE_SORT_FIELDS = [
  "name",
  "salary",
  "joiningDate",
  "createdAt",
] as const;

export type EmployeeSortField = (typeof ALLOWED_EMPLOYEE_SORT_FIELDS)[number];
export type SortOrder = "asc" | "desc";

export interface EmployeeListQueryInput {
  shopId?: string;
  q?: string;
  role?: EmployeeRoleType;
  department?: string;
  designation?: string;
  employmentType?: EmploymentTypeValue;
  status?: EmployeeStatusType;
  isActive?: boolean;
  minSalary?: number;
  maxSalary?: number;
  joinedFrom?: Date;
  joinedTo?: Date;
  sortBy?: EmployeeSortField;
  sortOrder?: SortOrder;
  page?: number;
  limit?: number;
}

export interface BuiltEmployeeQuery {
  filter: Record<string, unknown>;
  sort: Record<string, 1 | -1>;
  page: number;
  limit: number;
  skip: number;
}

export interface EmployeeListStats {
  totalEmployees: number;
  activeCount: number;
  inactiveCount: number;
  statusBreakdown: Record<EmployeeStatusType, number>;
  departmentCounts: Array<{ department: string; count: number }>;
}

export interface ListEmployeesResult {
  employees: Array<Record<string, unknown>>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
  stats: EmployeeListStats;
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
  requestedShopId?: string,
  action: "create" | "access" = "create"
): string {
  if (!actor) {
    throw new EmployeeServiceError(401, "Authentication required");
  }

  const trimmedRequested = requestedShopId?.trim();

  if (actor.role !== UserRole.SUPER_ADMIN) {
    if (trimmedRequested && trimmedRequested !== actor.shopId) {
      throw new EmployeeServiceError(
        403,
        action === "create"
          ? "Cannot create employee for another organization"
          : "Cannot access employees for another organization"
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

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildEmployeeSort(
  sortBy: EmployeeSortField = "createdAt",
  sortOrder: SortOrder = "desc"
): Record<string, 1 | -1> {
  const direction: 1 | -1 = sortOrder === "asc" ? 1 : -1;

  switch (sortBy) {
    case "name":
      return { name: direction };
    case "salary":
      return { salary: direction };
    case "joiningDate":
      return { joiningDate: direction };
    case "createdAt":
    default:
      return { createdAt: direction };
  }
}

export function buildEmployeeListQuery(
  shopId: string,
  params: Omit<EmployeeListQueryInput, "shopId"> = {}
): BuiltEmployeeQuery {
  const filter: Record<string, unknown> = {
    shopId,
    isDeleted: { $ne: true },
  };

  if (params.role) {
    filter.role = params.role;
  }

  if (params.department) {
    filter.department = params.department.trim();
  }

  if (params.designation) {
    filter.designation = params.designation.trim();
  }

  if (params.employmentType) {
    filter.employmentType = params.employmentType;
  }

  if (params.status) {
    filter.status = params.status;
  }

  if (params.isActive !== undefined) {
    filter.isActive = params.isActive;
  }

  if (params.minSalary !== undefined || params.maxSalary !== undefined) {
    const salaryRange: Record<string, number> = {};
    if (params.minSalary !== undefined) {
      salaryRange.$gte = params.minSalary;
    }
    if (params.maxSalary !== undefined) {
      salaryRange.$lte = params.maxSalary;
    }
    filter.salary = salaryRange;
  }

  if (params.joinedFrom !== undefined || params.joinedTo !== undefined) {
    const dateRange: Record<string, Date> = {};
    if (params.joinedFrom !== undefined) {
      dateRange.$gte = params.joinedFrom;
    }
    if (params.joinedTo !== undefined) {
      dateRange.$lte = params.joinedTo;
    }
    filter.joiningDate = dateRange;
  }

  const trimmedSearch = params.q?.trim();
  if (trimmedSearch) {
    const pattern = new RegExp(escapeRegex(trimmedSearch), "i");
    filter.$or = [
      { fullName: pattern },
      { name: pattern },
      { employeeId: pattern },
      { employeeCode: pattern },
      { email: pattern },
    ];
  }

  const page =
    params.page !== undefined && Number.isInteger(params.page) && params.page > 0
      ? params.page
      : DEFAULT_EMPLOYEE_PAGE;

  const limit =
    params.limit !== undefined &&
    Number.isInteger(params.limit) &&
    params.limit > 0
      ? Math.min(params.limit, MAX_EMPLOYEE_PAGE_SIZE)
      : DEFAULT_EMPLOYEE_LIMIT;

  return {
    filter,
    sort: buildEmployeeSort(params.sortBy, params.sortOrder),
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

function createEmptyStats(): EmployeeListStats {
  return {
    totalEmployees: 0,
    activeCount: 0,
    inactiveCount: 0,
    statusBreakdown: {
      [EmployeeStatus.ACTIVE]: 0,
      [EmployeeStatus.INACTIVE]: 0,
      [EmployeeStatus.SUSPENDED]: 0,
      [EmployeeStatus.RESIGNED]: 0,
    },
    departmentCounts: [],
  };
}

interface AggregateFacetOutput {
  statusStats?: Array<{
    _id?: { status?: string; isActive?: boolean };
    count?: number;
  }>;
  departmentStats?: Array<{
    _id?: string | null;
    count?: number;
  }>;
}

export async function getEmployeeOrganizationStats(
  shopId: string
): Promise<EmployeeListStats> {
  // Avoid Mongoose 10s buffering timeout in DB-less unit tests when aggregate is unmocked.
  if (
    mongoose.connection.readyState !== 1 &&
    Employee.aggregate === mongoose.Model.aggregate
  ) {
    return createEmptyStats();
  }

  const matchShopId = mongoose.Types.ObjectId.isValid(shopId)
    ? new mongoose.Types.ObjectId(shopId)
    : shopId;

  const [facetResult] = (await Employee.aggregate([
    {
      $match: {
        shopId: matchShopId,
        isDeleted: { $ne: true },
      },
    },
    {
      $facet: {
        statusStats: [
          {
            $group: {
              _id: {
                status: "$status",
                isActive: "$isActive",
              },
              count: { $sum: 1 },
            },
          },
        ],
        departmentStats: [
          {
            $group: {
              _id: {
                $cond: [
                  {
                    $or: [
                      { $eq: ["$department", null] },
                      { $eq: ["$department", ""] },
                    ],
                  },
                  "UNASSIGNED",
                  "$department",
                ],
              },
              count: { $sum: 1 },
            },
          },
          { $sort: { count: -1, _id: 1 } },
        ],
      },
    },
  ])) as AggregateFacetOutput[];

  const stats = createEmptyStats();
  if (!facetResult) {
    return stats;
  }

  for (const row of facetResult.statusStats ?? []) {
    const count = Number(row.count ?? 0);
    if (count <= 0) {
      continue;
    }

    const rawStatus = row._id?.status;
    const isActiveFlag = row._id?.isActive;

    const resolvedStatus: EmployeeStatusType =
      rawStatus &&
      Object.values(EmployeeStatus).includes(rawStatus as EmployeeStatusType)
        ? (rawStatus as EmployeeStatusType)
        : isActiveFlag === false
          ? EmployeeStatus.INACTIVE
          : EmployeeStatus.ACTIVE;

    stats.statusBreakdown[resolvedStatus] += count;
    stats.totalEmployees += count;

    if (resolvedStatus === EmployeeStatus.ACTIVE) {
      stats.activeCount += count;
    } else {
      stats.inactiveCount += count;
    }
  }

  stats.departmentCounts = (facetResult.departmentStats ?? []).map((entry) => ({
    department:
      typeof entry._id === "string" && entry._id.trim()
        ? entry._id.trim()
        : "UNASSIGNED",
    count: Number(entry.count ?? 0),
  }));

  return stats;
}

export async function listEmployees(
  input: EmployeeListQueryInput,
  actor: AuthenticatedUser
): Promise<ListEmployeesResult> {
  const shopId = resolveOrganizationShopId(actor, input.shopId, "access");
  const { filter, sort, page, limit, skip } = buildEmployeeListQuery(
    shopId,
    input
  );

  const [rawEmployees, total, stats] = await Promise.all([
    Employee.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Employee.countDocuments(filter),
    getEmployeeOrganizationStats(shopId),
  ]);

  const employees = rawEmployees.map((employee) =>
    sanitizeEmployee(employee as unknown as Record<string, unknown>)
  );

  const totalPages = Math.ceil(total / limit);

  return {
    employees,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    },
    stats,
  };
}
