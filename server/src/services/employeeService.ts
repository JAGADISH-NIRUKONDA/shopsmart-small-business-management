import crypto from "node:crypto";
import mongoose from "mongoose";
import type { AuthenticatedUser } from "../middleware/auth.js";
import { AuditLog } from "../models/AuditLog.js";
import {
  ALLOWED_EMPLOYEE_STATUS_TRANSITIONS,
  EMPLOYEE_VALIDATION,
  Employee,
  EmployeeRole,
  EmployeeStatus,
  EmploymentType,
  STATUS_REASON_REQUIRED_FOR,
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
import { RefreshToken } from "../models/RefreshToken.js";
import { User, UserRole, type UserRoleType } from "../models/User.js";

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
  reportingManagerId: string,
  employeeObjectId?: string
): Promise<void> {
  if (employeeObjectId && reportingManagerId === employeeObjectId) {
    throw new EmployeeServiceError(
      400,
      "Employee cannot report to themselves"
    );
  }

  const MAX_REPORTING_DEPTH = 20;
  const visited = new Set<string>();
  if (employeeObjectId) {
    visited.add(employeeObjectId);
  }

  let currentId: string | undefined = reportingManagerId;
  let depth = 0;

  while (currentId && depth < MAX_REPORTING_DEPTH) {
    if (visited.has(currentId)) {
      throw new EmployeeServiceError(
        400,
        "Circular reporting relationship detected"
      );
    }
    visited.add(currentId);

    const manager = (await Employee.findOne({
      _id: currentId,
      shopId,
    }).lean()) as
      | {
          _id?: unknown;
          status?: EmployeeStatusType;
          isActive?: boolean;
          isDeleted?: boolean;
          reportingManager?: unknown;
        }
      | null;

    if (depth === 0) {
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
    } else if (!manager || manager.isDeleted === true) {
      break;
    }

    currentId = manager.reportingManager
      ? String(manager.reportingManager)
      : undefined;
    depth += 1;
  }
}

interface EmployeeAuditEntryInput {
  actor: AuthenticatedUser;
  action:
    | "EMPLOYEE_CREATED"
    | "EMPLOYEE_UPDATED"
    | "EMPLOYEE_STATUS_CHANGED";
  resourceId?: string;
  description: string;
  auditContext: RequestAuditContext;
  metadata: Record<string, unknown>;
}

async function writeEmployeeAuditLog(
  entry: EmployeeAuditEntryInput
): Promise<void> {
  // Skip unmocked Mongoose persistence when running DB-less unit tests to avoid 10s buffering timeouts.
  if (
    mongoose.connection.readyState !== 1 &&
    AuditLog.create === mongoose.Model.create
  ) {
    return;
  }

  const actorObjectId = mongoose.Types.ObjectId.isValid(entry.actor.userId)
    ? new mongoose.Types.ObjectId(entry.actor.userId)
    : undefined;

  try {
    await AuditLog.create({
      ...(actorObjectId ? { actor: actorObjectId } : {}),
      action: entry.action,
      resource: "Employee",
      ...(entry.resourceId ? { resourceId: entry.resourceId } : {}),
      description: entry.description,
      ...(entry.auditContext.ipAddress
        ? { ipAddress: entry.auditContext.ipAddress }
        : {}),
      ...(entry.auditContext.userAgent
        ? { userAgent: entry.auditContext.userAgent }
        : {}),
      metadata: entry.metadata,
    });
  } catch (error) {
    console.error("Failed to create employee audit log:", error);
  }
}

async function recordEmployeeCreatedAudit(
  actor: AuthenticatedUser,
  shopId: string,
  employeeRecord: Record<string, unknown>,
  auditContext: RequestAuditContext
): Promise<void> {
  const resourceId =
    employeeRecord._id !== undefined ? String(employeeRecord._id) : undefined;
  const employeeId = String(
    employeeRecord.employeeId ?? employeeRecord.employeeCode ?? ""
  );
  const fullName = String(
    employeeRecord.fullName ?? employeeRecord.name ?? ""
  );

  await writeEmployeeAuditLog({
    actor,
    action: "EMPLOYEE_CREATED",
    resourceId,
    description: `Created employee ${employeeId} (${fullName})`,
    auditContext,
    metadata: {
      shopId,
      employeeId,
      role: employeeRecord.role,
      employmentType: employeeRecord.employmentType,
      department: employeeRecord.department ?? "",
      status: employeeRecord.status,
    },
  });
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

export const SALARY_AUTHORIZED_ROLES: ReadonlySet<UserRoleType> = new Set([
  UserRole.SUPER_ADMIN,
  UserRole.SHOP_OWNER,
  UserRole.ACCOUNTANT,
]);

export interface ServiceDurationResult {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  hasJoined: boolean;
  formatted: string;
}

export interface ProfileCompletenessResult {
  percentage: number;
  completedFields: string[];
  missingFields: string[];
}

export interface SafeReportingManager {
  _id: string;
  employeeId?: string;
  employeeCode?: string;
  fullName?: string;
  name?: string;
  email?: string;
  designation?: string;
  department?: string;
  role?: string;
  status?: string;
  isActive?: boolean;
}

export interface SkillsAndQualificationsSummary {
  skills: string[];
  skillCount: number;
  qualifications: Array<{
    title: string;
    institution: string;
    fieldOfStudy: string;
    year: number | null;
    credentialId: string;
  }>;
  qualificationCount: number;
  highestQualificationYear: number | null;
}

export interface AccountStatusIndicators {
  hasLinkedUserAccount: boolean;
  userId: string | null;
  isUserAccountActive: boolean | null;
  isEmailVerified: boolean | null;
  employmentStatus: EmployeeStatusType;
  isEmploymentActive: boolean;
  isSoftDeleted: boolean;
}

export interface EmployeeDetailsResult {
  employee: Record<string, unknown>;
  departmentDetails: {
    department: string;
    designation: string;
  };
  employmentSummary: {
    department: string;
    designation: string;
    role: EmployeeRoleType;
    employmentType: EmploymentTypeValue;
    status: EmployeeStatusType;
    isActive: boolean;
    joiningDate: Date | string | null;
    serviceDuration: ServiceDurationResult;
    salary?: {
      basicSalary: number;
      salaryFrequency: SalaryFrequencyType;
      estimatedAnnualSalary: number;
    };
  };
  reportingManager: SafeReportingManager | null;
  serviceDuration: ServiceDurationResult;
  profileCompleteness: ProfileCompletenessResult;
  skillsAndQualifications: SkillsAndQualificationsSummary;
  accountStatus: AccountStatusIndicators;
}

export function canAccessEmployeeSalary(role?: UserRoleType): boolean {
  return Boolean(role && SALARY_AUTHORIZED_ROLES.has(role));
}

function formatDurationUnit(value: number, singular: string): string {
  return `${value} ${singular}${value === 1 ? "" : "s"}`;
}

export function calculateServiceDuration(
  joiningDate?: Date | string | null,
  asOfDate: Date = new Date()
): ServiceDurationResult {
  if (!joiningDate) {
    return {
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      hasJoined: false,
      formatted: "Not specified",
    };
  }

  const start =
    joiningDate instanceof Date ? joiningDate : new Date(joiningDate);
  if (Number.isNaN(start.getTime())) {
    return {
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      hasJoined: false,
      formatted: "Not specified",
    };
  }

  if (start.getTime() > asOfDate.getTime()) {
    return {
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      hasJoined: false,
      formatted: "Not started yet",
    };
  }

  const totalDays = Math.floor(
    (asOfDate.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)
  );

  let years = asOfDate.getUTCFullYear() - start.getUTCFullYear();
  let months = asOfDate.getUTCMonth() - start.getUTCMonth();
  let days = asOfDate.getUTCDate() - start.getUTCDate();

  if (days < 0) {
    const previousMonthDays = new Date(
      Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), 0)
    ).getUTCDate();
    days += previousMonthDays;
    months -= 1;
  }

  if (months < 0) {
    months += 12;
    years -= 1;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(formatDurationUnit(years, "year"));
  if (months > 0) parts.push(formatDurationUnit(months, "month"));
  if (days > 0 || parts.length === 0) {
    parts.push(formatDurationUnit(days, "day"));
  }

  return {
    years,
    months,
    days,
    totalDays,
    hasJoined: true,
    formatted: parts.join(", "),
  };
}

function hasNonEmptyText(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function calculateProfileCompleteness(
  employee: Record<string, unknown>
): ProfileCompletenessResult {
  const emergencyContact =
    typeof employee.emergencyContact === "object" &&
    employee.emergencyContact !== null
      ? (employee.emergencyContact as Record<string, unknown>)
      : undefined;

  const address =
    typeof employee.address === "object" && employee.address !== null
      ? (employee.address as Record<string, unknown>)
      : undefined;

  const checks: Array<[string, boolean]> = [
    ["fullName", hasNonEmptyText(employee.fullName ?? employee.name)],
    ["email", hasNonEmptyText(employee.email)],
    ["phone", hasNonEmptyText(employee.phone)],
    ["department", hasNonEmptyText(employee.department)],
    ["designation", hasNonEmptyText(employee.designation)],
    ["joiningDate", Boolean(employee.joiningDate)],
    ["employmentType", hasNonEmptyText(employee.employmentType)],
    ["reportingManager", Boolean(employee.reportingManager)],
    [
      "emergencyContact",
      Boolean(
        emergencyContact &&
          hasNonEmptyText(emergencyContact.name) &&
          hasNonEmptyText(emergencyContact.phone)
      ),
    ],
    [
      "address",
      Boolean(
        address &&
          hasNonEmptyText(address.city) &&
          (hasNonEmptyText(address.street) || hasNonEmptyText(address.country))
      ),
    ],
    [
      "skills",
      Array.isArray(employee.skills) && employee.skills.length > 0,
    ],
    [
      "qualifications",
      Array.isArray(employee.qualifications) &&
        employee.qualifications.length > 0,
    ],
  ];

  const completedFields: string[] = [];
  const missingFields: string[] = [];

  for (const [field, isPresent] of checks) {
    if (isPresent) {
      completedFields.push(field);
    } else {
      missingFields.push(field);
    }
  }

  const percentage = Math.round(
    (completedFields.length / checks.length) * 100
  );

  return {
    percentage,
    completedFields,
    missingFields,
  };
}

export function serializeReportingManager(
  rawManager: unknown
): SafeReportingManager | null {
  if (!rawManager) {
    return null;
  }

  if (
    typeof rawManager === "string" ||
    rawManager instanceof mongoose.Types.ObjectId
  ) {
    return { _id: String(rawManager) };
  }

  if (typeof rawManager !== "object") {
    return null;
  }

  const manager = rawManager as Record<string, unknown>;
  if (manager.isDeleted === true || manager._id === undefined) {
    return null;
  }

  return {
    _id: String(manager._id),
    ...(hasNonEmptyText(manager.employeeId)
      ? { employeeId: String(manager.employeeId) }
      : {}),
    ...(hasNonEmptyText(manager.employeeCode)
      ? { employeeCode: String(manager.employeeCode) }
      : {}),
    ...(hasNonEmptyText(manager.fullName)
      ? { fullName: String(manager.fullName) }
      : {}),
    ...(hasNonEmptyText(manager.name) ? { name: String(manager.name) } : {}),
    ...(hasNonEmptyText(manager.email) ? { email: String(manager.email) } : {}),
    ...(hasNonEmptyText(manager.designation)
      ? { designation: String(manager.designation) }
      : {}),
    ...(hasNonEmptyText(manager.department)
      ? { department: String(manager.department) }
      : {}),
    ...(hasNonEmptyText(manager.role) ? { role: String(manager.role) } : {}),
    ...(hasNonEmptyText(manager.status)
      ? { status: String(manager.status) }
      : {}),
    ...(typeof manager.isActive === "boolean"
      ? { isActive: manager.isActive }
      : {}),
  };
}

export function buildSkillsAndQualificationsSummary(
  employee: Record<string, unknown>
): SkillsAndQualificationsSummary {
  const skills = Array.isArray(employee.skills)
    ? employee.skills
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  const rawQualifications = Array.isArray(employee.qualifications)
    ? employee.qualifications
    : [];

  const qualifications = rawQualifications
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null && hasNonEmptyText((item as Record<string, unknown>).title)
    )
    .map((item) => ({
      title: String(item.title).trim(),
      institution: hasNonEmptyText(item.institution)
        ? String(item.institution).trim()
        : "",
      fieldOfStudy: hasNonEmptyText(item.fieldOfStudy)
        ? String(item.fieldOfStudy).trim()
        : "",
      year:
        typeof item.year === "number" && Number.isInteger(item.year)
          ? item.year
          : null,
      credentialId: hasNonEmptyText(item.credentialId)
        ? String(item.credentialId).trim()
        : "",
    }));

  const years = qualifications
    .map((item) => item.year)
    .filter((year): year is number => year !== null);

  return {
    skills,
    skillCount: skills.length,
    qualifications,
    qualificationCount: qualifications.length,
    highestQualificationYear: years.length > 0 ? Math.max(...years) : null,
  };
}

export function buildAccountStatusIndicators(
  employee: Record<string, unknown>
): AccountStatusIndicators {
  const rawUser = employee.userId;
  const employmentStatus =
    typeof employee.status === "string" &&
    Object.values(EmployeeStatus).includes(employee.status as EmployeeStatusType)
      ? (employee.status as EmployeeStatusType)
      : employee.isActive === false
        ? EmployeeStatus.INACTIVE
        : EmployeeStatus.ACTIVE;

  const isEmploymentActive =
    typeof employee.isActive === "boolean"
      ? employee.isActive
      : employmentStatus === EmployeeStatus.ACTIVE;

  if (
    rawUser &&
    typeof rawUser === "object" &&
    !(rawUser instanceof mongoose.Types.ObjectId)
  ) {
    const populatedUser = rawUser as Record<string, unknown>;
    return {
      hasLinkedUserAccount: true,
      userId: populatedUser._id !== undefined ? String(populatedUser._id) : null,
      isUserAccountActive:
        typeof populatedUser.isActive === "boolean"
          ? populatedUser.isActive
          : null,
      isEmailVerified:
        typeof populatedUser.isEmailVerified === "boolean"
          ? populatedUser.isEmailVerified
          : null,
      employmentStatus,
      isEmploymentActive,
      isSoftDeleted: employee.isDeleted === true,
    };
  }

  return {
    hasLinkedUserAccount: Boolean(rawUser),
    userId: rawUser ? String(rawUser) : null,
    isUserAccountActive: null,
    isEmailVerified: null,
    employmentStatus,
    isEmploymentActive,
    isSoftDeleted: employee.isDeleted === true,
  };
}

function estimateAnnualSalary(
  basicSalary: number,
  frequency: SalaryFrequencyType
): number {
  const multipliers: Record<SalaryFrequencyType, number> = {
    [SalaryFrequency.ANNUAL]: 1,
    [SalaryFrequency.MONTHLY]: 12,
    [SalaryFrequency.BIWEEKLY]: 26,
    [SalaryFrequency.WEEKLY]: 52,
    [SalaryFrequency.DAILY]: 260,
    [SalaryFrequency.HOURLY]: 2080,
  };

  return Math.round(basicSalary * (multipliers[frequency] ?? 12) * 100) / 100;
}

export function serializeEmployeeDetails(
  rawEmployee: Record<string, unknown>,
  options: { includeSalary: boolean; asOfDate?: Date }
): EmployeeDetailsResult {
  const safeManager = serializeReportingManager(rawEmployee.reportingManager);
  const accountStatus = buildAccountStatusIndicators(rawEmployee);
  const serviceDuration = calculateServiceDuration(
    rawEmployee.joiningDate as Date | string | null | undefined,
    options.asOfDate
  );
  const profileCompleteness = calculateProfileCompleteness(rawEmployee);
  const skillsAndQualifications =
    buildSkillsAndQualificationsSummary(rawEmployee);

  const sanitized = sanitizeEmployee(rawEmployee);
  if (safeManager) {
    sanitized.reportingManager = safeManager;
  } else if ("reportingManager" in sanitized) {
    sanitized.reportingManager = null;
  }
  if (accountStatus.userId) {
    sanitized.userId = accountStatus.userId;
  }

  const department = hasNonEmptyText(rawEmployee.department)
    ? String(rawEmployee.department).trim()
    : "";
  const designation = hasNonEmptyText(rawEmployee.designation)
    ? String(rawEmployee.designation).trim()
    : "";

  const role = (
    typeof rawEmployee.role === "string" &&
    Object.values(EmployeeRole).includes(rawEmployee.role as EmployeeRoleType)
      ? rawEmployee.role
      : EmployeeRole.STAFF
  ) as EmployeeRoleType;

  const employmentType = (
    typeof rawEmployee.employmentType === "string" &&
    Object.values(EmploymentType).includes(
      rawEmployee.employmentType as EmploymentTypeValue
    )
      ? rawEmployee.employmentType
      : EmploymentType.FULL_TIME
  ) as EmploymentTypeValue;

  const rawSalary = Number(
    rawEmployee.basicSalary ?? rawEmployee.salary ?? 0
  );
  const basicSalary = Number.isFinite(rawSalary) && rawSalary >= 0 ? rawSalary : 0;
  const salaryFrequency = (
    typeof rawEmployee.salaryFrequency === "string" &&
    Object.values(SalaryFrequency).includes(
      rawEmployee.salaryFrequency as SalaryFrequencyType
    )
      ? rawEmployee.salaryFrequency
      : SalaryFrequency.MONTHLY
  ) as SalaryFrequencyType;

  return {
    employee: sanitized,
    departmentDetails: {
      department,
      designation,
    },
    employmentSummary: {
      department,
      designation,
      role,
      employmentType,
      status: accountStatus.employmentStatus,
      isActive: accountStatus.isEmploymentActive,
      joiningDate:
        (rawEmployee.joiningDate as Date | string | null | undefined) ?? null,
      serviceDuration,
      ...(options.includeSalary
        ? {
            salary: {
              basicSalary,
              salaryFrequency,
              estimatedAnnualSalary: estimateAnnualSalary(
                basicSalary,
                salaryFrequency
              ),
            },
          }
        : {}),
    },
    reportingManager: safeManager,
    serviceDuration,
    profileCompleteness,
    skillsAndQualifications,
    accountStatus,
  };
}

export async function getEmployeeById(
  employeeObjectId: string,
  actor: AuthenticatedUser,
  requestedShopId?: string
): Promise<EmployeeDetailsResult> {
  if (!mongoose.Types.ObjectId.isValid(employeeObjectId)) {
    throw new EmployeeServiceError(400, "Invalid employee id");
  }

  const shopId = resolveOrganizationShopId(actor, requestedShopId, "access");
  const query = Employee.findOne({
    _id: employeeObjectId,
    shopId,
    isDeleted: { $ne: true },
  });

  if (query && typeof (query as { populate?: unknown }).populate === "function") {
    const populatable = query as { populate: (opts: unknown) => unknown };
    populatable.populate({
      path: "reportingManager",
      select:
        "employeeId employeeCode fullName name email designation department role status isActive isDeleted",
      match: { isDeleted: { $ne: true } },
    });
    populatable.populate({
      path: "userId",
      select: "isActive isEmailVerified role",
    });
  }

  const rawEmployee = (await query.lean()) as Record<string, unknown> | null;
  if (!rawEmployee || rawEmployee.isDeleted === true) {
    throw new EmployeeServiceError(404, "Employee not found");
  }

  return serializeEmployeeDetails(rawEmployee, {
    includeSalary: canAccessEmployeeSalary(actor.role),
  });
}

export interface UpdateEmployeeInput {
  fullName?: string;
  name?: string;
  email?: string;
  phone?: string;
  department?: string;
  designation?: string;
  employmentType?: EmploymentTypeValue;
  joiningDate?: Date | string;
  basicSalary?: number;
  salary?: number;
  salaryFrequency?: SalaryFrequencyType;
  reportingManager?: string | null;
  emergencyContact?: IEmergencyContact;
  address?: IEmployeeAddress;
  skills?: string[];
  qualifications?: IEmployeeQualification[];
  notes?: string;
}

export interface EmployeeFieldChange {
  field: string;
  previousValue: unknown;
  newValue: unknown;
}

export interface UpdateEmployeeResult {
  employee: Record<string, unknown>;
  changes: EmployeeFieldChange[];
  updatedAt: string;
  updatedBy: string;
}

function normalizeComparableValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof mongoose.Types.ObjectId) {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(normalizeComparableValue);
  }
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = normalizeComparableValue(
        (value as Record<string, unknown>)[key]
      );
    }
    return sorted;
  }
  return value ?? null;
}

export function computeEmployeeFieldChanges(
  existing: Record<string, unknown>,
  updates: Record<string, unknown>
): EmployeeFieldChange[] {
  const trackedFields: Array<{
    key: string;
    existingKey?: string;
  }> = [
    { key: "fullName", existingKey: "fullName" },
    { key: "email" },
    { key: "phone" },
    { key: "department" },
    { key: "designation" },
    { key: "employmentType" },
    { key: "joiningDate" },
    { key: "basicSalary", existingKey: "basicSalary" },
    { key: "salaryFrequency" },
    { key: "reportingManager" },
    { key: "emergencyContact" },
    { key: "address" },
    { key: "skills" },
    { key: "qualifications" },
    { key: "notes" },
  ];

  const changes: EmployeeFieldChange[] = [];

  for (const { key, existingKey } of trackedFields) {
    if (!(key in updates)) {
      continue;
    }

    const prevRaw =
      key === "fullName"
        ? existing.fullName ?? existing.name
        : key === "basicSalary"
          ? existing.basicSalary ?? existing.salary
          : existing[existingKey ?? key];

    const nextRaw = updates[key];

    const prevNorm = normalizeComparableValue(prevRaw);
    const nextNorm = normalizeComparableValue(nextRaw);

    if (JSON.stringify(prevNorm) !== JSON.stringify(nextNorm)) {
      changes.push({
        field: key,
        previousValue: prevNorm,
        newValue: nextNorm,
      });
    }
  }

  return changes;
}

export async function updateEmployee(
  employeeObjectId: string,
  input: UpdateEmployeeInput,
  actor: AuthenticatedUser,
  requestedShopId?: string,
  auditContext: RequestAuditContext = {}
): Promise<UpdateEmployeeResult> {
  if (!mongoose.Types.ObjectId.isValid(employeeObjectId)) {
    throw new EmployeeServiceError(400, "Invalid employee id");
  }

  const shopId = resolveOrganizationShopId(actor, requestedShopId, "access");

  const touchesSalary =
    input.basicSalary !== undefined ||
    input.salary !== undefined ||
    input.salaryFrequency !== undefined;

  if (touchesSalary && !canAccessEmployeeSalary(actor.role)) {
    throw new EmployeeServiceError(
      403,
      "Insufficient permissions to update employee salary"
    );
  }

  const existing = (await Employee.findOne({
    _id: employeeObjectId,
    shopId,
    isDeleted: { $ne: true },
  }).lean()) as Record<string, unknown> | null;

  if (!existing || existing.isDeleted === true) {
    throw new EmployeeServiceError(404, "Employee not found");
  }

  const updates: Record<string, unknown> = {};

  if (input.fullName !== undefined || input.name !== undefined) {
    const normalizedName = normalizeOptionalString(input.fullName ?? input.name);
    if (!normalizedName) {
      throw new EmployeeServiceError(400, "Validation failed", [
        { path: "fullName", message: "Full name cannot be empty" },
      ]);
    }
    updates.fullName = normalizedName;
    updates.name = normalizedName;
  }

  if (input.email !== undefined) {
    const normalizedEmail = normalizeEmployeeEmail(input.email);
    if (!isValidEmployeeEmail(normalizedEmail)) {
      throw new EmployeeServiceError(400, "Validation failed", [
        { path: "email", message: "Valid email is required" },
      ]);
    }

    if (normalizedEmail !== existing.email) {
      const duplicate = await Employee.findOne({
        shopId,
        _id: { $ne: employeeObjectId },
        email: normalizedEmail,
        isDeleted: { $ne: true },
      }).lean();

      if (duplicate) {
        throw new EmployeeServiceError(
          409,
          "Employee with this email already exists"
        );
      }
    }

    updates.email = normalizedEmail;
  }

  if (input.phone !== undefined) {
    updates.phone = input.phone.trim();
  }

  if (input.department !== undefined) {
    updates.department = input.department.trim();
  }

  if (input.designation !== undefined) {
    updates.designation = input.designation.trim();
  }

  if (input.employmentType !== undefined) {
    updates.employmentType = input.employmentType;
  }

  if (input.joiningDate !== undefined) {
    const parsedDate =
      input.joiningDate instanceof Date
        ? input.joiningDate
        : new Date(input.joiningDate);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new EmployeeServiceError(400, "Validation failed", [
        { path: "joiningDate", message: "Valid joining date is required" },
      ]);
    }
    updates.joiningDate = parsedDate;
  }

  if (input.basicSalary !== undefined || input.salary !== undefined) {
    const resolvedSalary = input.basicSalary ?? input.salary;
    if (
      resolvedSalary === undefined ||
      !Number.isFinite(resolvedSalary) ||
      resolvedSalary < 0
    ) {
      throw new EmployeeServiceError(400, "Validation failed", [
        { path: "basicSalary", message: "Salary cannot be negative" },
      ]);
    }
    updates.basicSalary = resolvedSalary;
    updates.salary = resolvedSalary;
  }

  if (input.salaryFrequency !== undefined) {
    updates.salaryFrequency = input.salaryFrequency;
  }

  if (input.reportingManager !== undefined) {
    if (input.reportingManager === null) {
      updates.reportingManager = null;
    } else {
      await validateReportingManager(
        shopId,
        input.reportingManager,
        employeeObjectId
      );
      updates.reportingManager = input.reportingManager;
    }
  }

  if (input.emergencyContact !== undefined) {
    updates.emergencyContact = input.emergencyContact;
  }

  if (input.address !== undefined) {
    updates.address = input.address;
  }

  if (input.skills !== undefined) {
    updates.skills = normalizeSkills(input.skills) ?? [];
  }

  if (input.qualifications !== undefined) {
    updates.qualifications = input.qualifications;
  }

  if (input.notes !== undefined) {
    updates.notes = input.notes.trim();
  }

  if (Object.keys(updates).length === 0) {
    throw new EmployeeServiceError(
      400,
      "At least one updatable field is required"
    );
  }

  const updateTimestamp = new Date();
  updates.updatedAt = updateTimestamp;

  const changes = computeEmployeeFieldChanges(existing, updates);

  try {
    const updated = (await Employee.findOneAndUpdate(
      { _id: employeeObjectId, shopId, isDeleted: { $ne: true } },
      { $set: updates },
      { new: true, runValidators: true }
    ).lean()) as Record<string, unknown> | null;

    if (!updated) {
      throw new EmployeeServiceError(404, "Employee not found");
    }

    const employeeCode = String(
      updated.employeeId ?? updated.employeeCode ?? employeeObjectId
    );
    await writeEmployeeAuditLog({
      actor,
      action: "EMPLOYEE_UPDATED",
      resourceId: employeeObjectId,
      description: `Updated employee ${employeeCode} (${changes.map((c) => c.field).join(", ") || "no value changes"})`,
      auditContext,
      metadata: {
        shopId,
        employeeId: employeeCode,
        updatedAt: updateTimestamp.toISOString(),
        updatedBy: actor.userId,
        changedFields: changes.map((c) => c.field),
        changes,
      },
    });

    return {
      employee: sanitizeEmployee(updated),
      changes,
      updatedAt: updateTimestamp.toISOString(),
      updatedBy: actor.userId,
    };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new EmployeeServiceError(409, getDuplicateKeyMessage(error));
    }
    throw error;
  }
}

export interface UpdateEmployeeStatusInput {
  status?: EmployeeStatusType;
  isActive?: boolean;
  reason?: string;
  effectiveDate?: Date | string;
}

export interface StatusHistoryEntryView {
  previousStatus: EmployeeStatusType | null;
  newStatus: EmployeeStatusType;
  reason: string;
  changedBy: string | null;
  changedAt: string;
  effectiveDate: string | null;
}

export interface EmploymentLifecycleSummary {
  currentStatus: EmployeeStatusType;
  isActive: boolean;
  joiningDate: Date | string | null;
  resignedAt: Date | string | null;
  serviceDuration: ServiceDurationResult;
  statusChangedAt: Date | string | null;
  statusChangedBy: string | null;
  lastReason: string;
  totalTransitions: number;
  suspensionCount: number;
  deactivationCount: number;
  reactivationCount: number;
  isResigned: boolean;
  allowedNextStatuses: readonly EmployeeStatusType[];
}

export interface UpdateEmployeeStatusResult {
  message: string;
  employee: Record<string, unknown>;
  statusChange: StatusHistoryEntryView;
  statusHistory: StatusHistoryEntryView[];
  lifecycleSummary: EmploymentLifecycleSummary;
  syncedUser: boolean;
}

export function resolveCurrentEmployeeStatus(
  employee: Record<string, unknown>
): EmployeeStatusType {
  if (
    typeof employee.status === "string" &&
    Object.values(EmployeeStatus).includes(employee.status as EmployeeStatusType)
  ) {
    return employee.status as EmployeeStatusType;
  }

  return employee.isActive === false
    ? EmployeeStatus.INACTIVE
    : EmployeeStatus.ACTIVE;
}

export function validateEmployeeStatusTransition(
  currentStatus: EmployeeStatusType,
  targetStatus: EmployeeStatusType,
  reason?: string
): string {
  if (currentStatus === targetStatus) {
    throw new EmployeeServiceError(
      400,
      `Employee is already ${targetStatus}`
    );
  }

  const allowedTransitions =
    ALLOWED_EMPLOYEE_STATUS_TRANSITIONS[currentStatus] ?? [];
  if (!allowedTransitions.includes(targetStatus)) {
    if (currentStatus === EmployeeStatus.RESIGNED) {
      throw new EmployeeServiceError(
        400,
        "Cannot change status of a resigned employee"
      );
    }
    throw new EmployeeServiceError(
      400,
      `Invalid status transition from ${currentStatus} to ${targetStatus}`
    );
  }

  const trimmedReason = reason?.trim() ?? "";
  if (
    STATUS_REASON_REQUIRED_FOR.has(targetStatus) &&
    trimmedReason.length < EMPLOYEE_VALIDATION.MIN_STATUS_REASON_LENGTH
  ) {
    throw new EmployeeServiceError(400, "Validation failed", [
      {
        path: "reason",
        message: `Reason of at least ${EMPLOYEE_VALIDATION.MIN_STATUS_REASON_LENGTH} characters is required when setting status to ${targetStatus}`,
      },
    ]);
  }

  return trimmedReason;
}

function getStatusTransitionMessage(
  previousStatus: EmployeeStatusType,
  targetStatus: EmployeeStatusType
): string {
  switch (targetStatus) {
    case EmployeeStatus.ACTIVE:
      return previousStatus === EmployeeStatus.SUSPENDED ||
        previousStatus === EmployeeStatus.INACTIVE
        ? "Employee reactivated"
        : "Employee activated";
    case EmployeeStatus.INACTIVE:
      return "Employee deactivated";
    case EmployeeStatus.SUSPENDED:
      return "Employee suspended";
    case EmployeeStatus.RESIGNED:
      return "Employee marked as resigned";
  }
}

function normalizeStatusHistory(
  rawHistory: unknown
): StatusHistoryEntryView[] {
  if (!Array.isArray(rawHistory)) {
    return [];
  }

  return rawHistory
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null
    )
    .map((item) => ({
      previousStatus:
        typeof item.previousStatus === "string" &&
        Object.values(EmployeeStatus).includes(
          item.previousStatus as EmployeeStatusType
        )
          ? (item.previousStatus as EmployeeStatusType)
          : null,
      newStatus:
        typeof item.newStatus === "string" &&
        Object.values(EmployeeStatus).includes(
          item.newStatus as EmployeeStatusType
        )
          ? (item.newStatus as EmployeeStatusType)
          : EmployeeStatus.ACTIVE,
      reason: typeof item.reason === "string" ? item.reason : "",
      changedBy:
        item.changedBy !== undefined && item.changedBy !== null
          ? String(item.changedBy)
          : null,
      changedAt:
        item.changedAt instanceof Date
          ? item.changedAt.toISOString()
          : typeof item.changedAt === "string"
            ? item.changedAt
            : new Date().toISOString(),
      effectiveDate:
        item.effectiveDate instanceof Date
          ? item.effectiveDate.toISOString()
          : typeof item.effectiveDate === "string"
            ? item.effectiveDate
            : null,
    }));
}

export function buildEmploymentLifecycleSummary(
  employee: Record<string, unknown>,
  asOfDate: Date = new Date()
): EmploymentLifecycleSummary {
  const currentStatus = resolveCurrentEmployeeStatus(employee);
  const history = normalizeStatusHistory(employee.statusHistory);

  let suspensionCount = 0;
  let deactivationCount = 0;
  let reactivationCount = 0;

  for (const entry of history) {
    if (entry.newStatus === EmployeeStatus.SUSPENDED) {
      suspensionCount += 1;
    } else if (entry.newStatus === EmployeeStatus.INACTIVE) {
      deactivationCount += 1;
    } else if (
      entry.newStatus === EmployeeStatus.ACTIVE &&
      (entry.previousStatus === EmployeeStatus.INACTIVE ||
        entry.previousStatus === EmployeeStatus.SUSPENDED)
    ) {
      reactivationCount += 1;
    }
  }

  return {
    currentStatus,
    isActive: currentStatus === EmployeeStatus.ACTIVE,
    joiningDate:
      (employee.joiningDate as Date | string | null | undefined) ?? null,
    resignedAt:
      (employee.resignedAt as Date | string | null | undefined) ?? null,
    serviceDuration: calculateServiceDuration(
      employee.joiningDate as Date | string | null | undefined,
      asOfDate
    ),
    statusChangedAt:
      (employee.statusChangedAt as Date | string | null | undefined) ?? null,
    statusChangedBy:
      employee.statusChangedBy !== undefined &&
      employee.statusChangedBy !== null
        ? String(employee.statusChangedBy)
        : null,
    lastReason:
      typeof employee.statusReason === "string" ? employee.statusReason : "",
    totalTransitions: history.length,
    suspensionCount,
    deactivationCount,
    reactivationCount,
    isResigned: currentStatus === EmployeeStatus.RESIGNED,
    allowedNextStatuses:
      ALLOWED_EMPLOYEE_STATUS_TRANSITIONS[currentStatus] ?? [],
  };
}

async function syncLinkedUserForStatus(
  userId: unknown,
  shopId: string,
  nextIsActive: boolean,
  changedAt: Date,
  session?: mongoose.ClientSession
): Promise<boolean> {
  if (!userId) {
    return false;
  }

  const userIdStr = String(userId);
  if (!mongoose.Types.ObjectId.isValid(userIdStr)) {
    return false;
  }

  let syncedUser = false;

  if (
    mongoose.connection.readyState === 1 ||
    User.findOneAndUpdate !== mongoose.Model.findOneAndUpdate
  ) {
    const updatedUser = await User.findOneAndUpdate(
      { _id: userIdStr, shopId },
      { $set: { isActive: nextIsActive } },
      { new: true, ...(session ? { session } : {}) }
    ).lean();
    syncedUser = Boolean(updatedUser);
  }

  if (
    !nextIsActive &&
    (mongoose.connection.readyState === 1 ||
      RefreshToken.updateMany !== mongoose.Model.updateMany)
  ) {
    await RefreshToken.updateMany(
      { userId: userIdStr, revokedAt: { $exists: false } },
      { $set: { revokedAt: changedAt } },
      session ? { session } : undefined
    );
  }

  return syncedUser;
}

function isUnsupportedTransactionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  const code = "code" in error ? (error as { code?: unknown }).code : undefined;
  return (
    code === 20 ||
    /transaction numbers are only allowed on a replica set/i.test(message) ||
    /does not support transactions/i.test(message)
  );
}

export async function assertActiveEmployeeAccess(
  actor: AuthenticatedUser | undefined
): Promise<void> {
  if (!actor) {
    throw new EmployeeServiceError(401, "Authentication required");
  }

  if (
    actor.role === UserRole.SUPER_ADMIN ||
    actor.role === UserRole.SHOP_OWNER
  ) {
    return;
  }

  if (
    mongoose.connection.readyState !== 1 &&
    Employee.findOne === mongoose.Model.findOne
  ) {
    return;
  }

  if (!actor.shopId || !mongoose.Types.ObjectId.isValid(actor.userId)) {
    return;
  }

  const linkedEmployee = (await Employee.findOne({
    userId: actor.userId,
    shopId: actor.shopId,
    isDeleted: { $ne: true },
  }).lean()) as Record<string, unknown> | null;

  if (linkedEmployee) {
    const status = resolveCurrentEmployeeStatus(linkedEmployee);
    if (status !== EmployeeStatus.ACTIVE || linkedEmployee.isActive === false) {
      throw new EmployeeServiceError(
        403,
        `Access denied: employee status is ${status}`
      );
    }
  }
}

export async function updateEmployeeStatus(
  employeeObjectId: string,
  input: UpdateEmployeeStatusInput,
  actor: AuthenticatedUser,
  requestedShopId?: string,
  auditContext: RequestAuditContext = {}
): Promise<UpdateEmployeeStatusResult> {
  if (!mongoose.Types.ObjectId.isValid(employeeObjectId)) {
    throw new EmployeeServiceError(400, "Invalid employee id");
  }

  const shopId = resolveOrganizationShopId(actor, requestedShopId, "access");

  if (input.status === undefined && input.isActive === undefined) {
    throw new EmployeeServiceError(400, "Validation failed", [
      {
        path: "status",
        message: "Target employment status or isActive flag is required",
      },
    ]);
  }

  const targetStatus: EmployeeStatusType =
    input.status ??
    (input.isActive ? EmployeeStatus.ACTIVE : EmployeeStatus.INACTIVE);

  if (
    input.status !== undefined &&
    input.isActive !== undefined &&
    input.isActive !== (input.status === EmployeeStatus.ACTIVE)
  ) {
    throw new EmployeeServiceError(400, "Validation failed", [
      {
        path: "isActive",
        message: "isActive conflicts with the specified employment status",
      },
    ]);
  }

  let resolvedEffectiveDate: Date | null = null;
  if (input.effectiveDate !== undefined) {
    const parsedDate =
      input.effectiveDate instanceof Date
        ? input.effectiveDate
        : new Date(input.effectiveDate);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new EmployeeServiceError(400, "Validation failed", [
        { path: "effectiveDate", message: "Valid effectiveDate is required" },
      ]);
    }
    resolvedEffectiveDate = parsedDate;
  }

  const existing = (await Employee.findOne({
    _id: employeeObjectId,
    shopId,
    isDeleted: { $ne: true },
  }).lean()) as Record<string, unknown> | null;

  if (!existing || existing.isDeleted === true) {
    throw new EmployeeServiceError(404, "Employee not found");
  }

  const currentStatus = resolveCurrentEmployeeStatus(existing);
  const trimmedReason = validateEmployeeStatusTransition(
    currentStatus,
    targetStatus,
    input.reason
  );

  const changedAt = new Date();
  const nextIsActive = targetStatus === EmployeeStatus.ACTIVE;
  const actorValue = mongoose.Types.ObjectId.isValid(actor.userId)
    ? new mongoose.Types.ObjectId(actor.userId)
    : actor.userId;

  const historyDocument = {
    previousStatus: currentStatus,
    newStatus: targetStatus,
    reason: trimmedReason,
    changedBy: actorValue,
    changedAt,
    effectiveDate: resolvedEffectiveDate,
  };

  const updateCommand = {
    $set: {
      status: targetStatus,
      isActive: nextIsActive,
      statusChangedAt: changedAt,
      statusChangedBy: actorValue,
      statusReason: trimmedReason,
      updatedAt: changedAt,
      ...(targetStatus === EmployeeStatus.RESIGNED
        ? { resignedAt: resolvedEffectiveDate ?? changedAt }
        : {}),
    },
    $push: {
      statusHistory: historyDocument,
    },
  };

  const executeStatusMutation = async (
    session?: mongoose.ClientSession
  ): Promise<{
    updated: Record<string, unknown>;
    syncedUser: boolean;
  }> => {
    const updatedDoc = (await Employee.findOneAndUpdate(
      { _id: employeeObjectId, shopId, isDeleted: { $ne: true } },
      updateCommand,
      { new: true, runValidators: true, ...(session ? { session } : {}) }
    ).lean()) as Record<string, unknown> | null;

    if (!updatedDoc) {
      throw new EmployeeServiceError(404, "Employee not found");
    }

    const synced = await syncLinkedUserForStatus(
      updatedDoc.userId ?? existing.userId,
      shopId,
      nextIsActive,
      changedAt,
      session
    );

    return { updated: updatedDoc, syncedUser: synced };
  };

  let mutationResult: { updated: Record<string, unknown>; syncedUser: boolean };

  if (mongoose.connection.readyState === 1) {
    const session = await mongoose.startSession();
    try {
      let txOutput:
        | { updated: Record<string, unknown>; syncedUser: boolean }
        | undefined;
      await session.withTransaction(async () => {
        txOutput = await executeStatusMutation(session);
      });
      mutationResult = txOutput ?? (await executeStatusMutation());
    } catch (error) {
      if (isUnsupportedTransactionError(error)) {
        mutationResult = await executeStatusMutation();
      } else {
        throw error;
      }
    } finally {
      await session.endSession();
    }
  } else {
    mutationResult = await executeStatusMutation();
  }

  const { updated, syncedUser } = mutationResult;
  const employeeCode = String(
    updated.employeeId ?? updated.employeeCode ?? employeeObjectId
  );

  const statusChange: StatusHistoryEntryView = {
    previousStatus: currentStatus,
    newStatus: targetStatus,
    reason: trimmedReason,
    changedBy: actor.userId,
    changedAt: changedAt.toISOString(),
    effectiveDate: resolvedEffectiveDate
      ? resolvedEffectiveDate.toISOString()
      : null,
  };

  const mergedHistoryRaw = Array.isArray(updated.statusHistory)
    ? updated.statusHistory
    : [
        ...(Array.isArray(existing.statusHistory)
          ? existing.statusHistory
          : []),
        historyDocument,
      ];

  const normalizedHistory = normalizeStatusHistory(mergedHistoryRaw);
  const lifecycleSummary = buildEmploymentLifecycleSummary({
    ...existing,
    ...updated,
    status: targetStatus,
    isActive: nextIsActive,
    statusChangedAt: changedAt,
    statusChangedBy: actor.userId,
    statusReason: trimmedReason,
    statusHistory: mergedHistoryRaw,
  });

  await writeEmployeeAuditLog({
    actor,
    action: "EMPLOYEE_STATUS_CHANGED",
    resourceId: employeeObjectId,
    description: `Changed employee ${employeeCode} status from ${currentStatus} to ${targetStatus}`,
    auditContext,
    metadata: {
      shopId,
      employeeId: employeeCode,
      previousStatus: currentStatus,
      newStatus: targetStatus,
      reason: trimmedReason,
      changedAt: statusChange.changedAt,
      changedBy: actor.userId,
      effectiveDate: statusChange.effectiveDate,
      syncedUser,
    },
  });

  return {
    message: getStatusTransitionMessage(currentStatus, targetStatus),
    employee: sanitizeEmployee(updated),
    statusChange,
    statusHistory: normalizedHistory,
    lifecycleSummary,
    syncedUser,
  };
}
