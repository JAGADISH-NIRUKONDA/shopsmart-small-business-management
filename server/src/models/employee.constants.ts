export const EmployeeRole = {
  MANAGER: "MANAGER",
  CASHIER: "CASHIER",
  INVENTORY_MANAGER: "INVENTORY_MANAGER",
  SALES_MANAGER: "SALES_MANAGER",
  PURCHASE_MANAGER: "PURCHASE_MANAGER",
  ACCOUNTANT: "ACCOUNTANT",
  STAFF: "STAFF",
} as const;

export type EmployeeRoleType =
  (typeof EmployeeRole)[keyof typeof EmployeeRole];

export const EMPLOYEE_ROLES = Object.freeze(
  Object.values(EmployeeRole)
) as readonly EmployeeRoleType[];

export const EmploymentType = {
  FULL_TIME: "FULL_TIME",
  PART_TIME: "PART_TIME",
  CONTRACT: "CONTRACT",
  INTERN: "INTERN",
  TEMPORARY: "TEMPORARY",
} as const;

export type EmploymentTypeValue =
  (typeof EmploymentType)[keyof typeof EmploymentType];

export const EMPLOYMENT_TYPES = Object.freeze(
  Object.values(EmploymentType)
) as readonly EmploymentTypeValue[];

export const EmployeeStatus = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
  SUSPENDED: "SUSPENDED",
  RESIGNED: "RESIGNED",
} as const;

export type EmployeeStatusType =
  (typeof EmployeeStatus)[keyof typeof EmployeeStatus];

export const EMPLOYEE_STATUSES = Object.freeze(
  Object.values(EmployeeStatus)
) as readonly EmployeeStatusType[];

export const SalaryFrequency = {
  HOURLY: "HOURLY",
  DAILY: "DAILY",
  WEEKLY: "WEEKLY",
  BIWEEKLY: "BIWEEKLY",
  MONTHLY: "MONTHLY",
  ANNUAL: "ANNUAL",
} as const;

export type SalaryFrequencyType =
  (typeof SalaryFrequency)[keyof typeof SalaryFrequency];

export const SALARY_FREQUENCIES = Object.freeze(
  Object.values(SalaryFrequency)
) as readonly SalaryFrequencyType[];

export const EmployeeDepartment = {
  MANAGEMENT: "MANAGEMENT",
  SALES: "SALES",
  INVENTORY: "INVENTORY",
  PURCHASING: "PURCHASING",
  FINANCE: "FINANCE",
  OPERATIONS: "OPERATIONS",
  HUMAN_RESOURCES: "HUMAN_RESOURCES",
  CUSTOMER_SUPPORT: "CUSTOMER_SUPPORT",
  IT: "IT",
  GENERAL: "GENERAL",
} as const;

export type EmployeeDepartmentType =
  (typeof EmployeeDepartment)[keyof typeof EmployeeDepartment];

export const EMPLOYEE_DEPARTMENTS = Object.freeze(
  Object.values(EmployeeDepartment)
) as readonly EmployeeDepartmentType[];

export const EMPLOYEE_VALIDATION = Object.freeze({
  EMPLOYEE_ID_REGEX: /^[A-Z0-9][A-Z0-9_-]{1,49}$/,
  EMAIL_REGEX: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  PHONE_REGEX: /^[+\d][\d\s\-()]{5,19}$/,
  MIN_NAME_LENGTH: 2,
  MAX_NAME_LENGTH: 120,
  MAX_FIELD_LENGTH: 100,
  MAX_NOTES_LENGTH: 2000,
  MIN_STATUS_REASON_LENGTH: 3,
  MAX_STATUS_REASON_LENGTH: 500,
  MIN_QUALIFICATION_YEAR: 1900,
  MAX_QUALIFICATION_YEAR: 2100,
});

export const ALLOWED_EMPLOYEE_STATUS_TRANSITIONS: Readonly<
  Record<EmployeeStatusType, readonly EmployeeStatusType[]>
> = Object.freeze({
  [EmployeeStatus.ACTIVE]: Object.freeze([
    EmployeeStatus.INACTIVE,
    EmployeeStatus.SUSPENDED,
    EmployeeStatus.RESIGNED,
  ]),
  [EmployeeStatus.INACTIVE]: Object.freeze([
    EmployeeStatus.ACTIVE,
    EmployeeStatus.RESIGNED,
  ]),
  [EmployeeStatus.SUSPENDED]: Object.freeze([
    EmployeeStatus.ACTIVE,
    EmployeeStatus.INACTIVE,
    EmployeeStatus.RESIGNED,
  ]),
  [EmployeeStatus.RESIGNED]: Object.freeze([]),
});

export const STATUS_REASON_REQUIRED_FOR: ReadonlySet<EmployeeStatusType> =
  new Set([EmployeeStatus.INACTIVE, EmployeeStatus.SUSPENDED]);

export const SENSITIVE_EMPLOYEE_FIELDS = Object.freeze([
  "basicSalary",
  "salary",
  "salaryFrequency",
  "emergencyContact",
  "address",
  "notes",
  "deletedBy",
  "statusHistory",
  "statusChangedBy",
  "statusReason",
] as const);

export type SensitiveEmployeeField =
  (typeof SENSITIVE_EMPLOYEE_FIELDS)[number];
