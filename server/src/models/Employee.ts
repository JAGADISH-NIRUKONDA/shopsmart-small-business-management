import mongoose, {
  Schema,
  type Document,
  type Model,
  type Query,
  type Types,
} from "mongoose";
import {
  ALLOWED_EMPLOYEE_STATUS_TRANSITIONS,
  EMPLOYEE_DEPARTMENTS,
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUSES,
  EMPLOYEE_VALIDATION,
  EMPLOYMENT_TYPES,
  EmployeeDepartment,
  EmployeeRole,
  EmployeeStatus,
  SALARY_FREQUENCIES,
  SENSITIVE_EMPLOYEE_FIELDS,
  STATUS_REASON_REQUIRED_FOR,
  SalaryFrequency,
  EmploymentType,
  type EmployeeDepartmentType,
  type EmployeeRoleType,
  type EmployeeStatusType,
  type EmploymentTypeValue,
  type SalaryFrequencyType,
  type SensitiveEmployeeField,
} from "./employee.constants.js";

export {
  ALLOWED_EMPLOYEE_STATUS_TRANSITIONS,
  EMPLOYEE_DEPARTMENTS,
  EMPLOYEE_ROLES,
  EMPLOYEE_STATUSES,
  EMPLOYEE_VALIDATION,
  EMPLOYMENT_TYPES,
  EmployeeDepartment,
  EmployeeRole,
  EmployeeStatus,
  SALARY_FREQUENCIES,
  SENSITIVE_EMPLOYEE_FIELDS,
  STATUS_REASON_REQUIRED_FOR,
  SalaryFrequency,
  EmploymentType,
  type EmployeeDepartmentType,
  type EmployeeRoleType,
  type EmployeeStatusType,
  type EmploymentTypeValue,
  type SalaryFrequencyType,
  type SensitiveEmployeeField,
};

export interface IEmergencyContact {
  name?: string;
  relationship?: string;
  phone?: string;
  email?: string;
}

export interface IEmployeeAddress {
  street?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface IEmployeeQualification {
  title: string;
  institution?: string;
  fieldOfStudy?: string;
  year?: number;
  credentialId?: string;
}

export interface IEmployeeStatusHistoryEntry {
  previousStatus?: EmployeeStatusType | null;
  newStatus: EmployeeStatusType;
  reason?: string;
  changedBy?: Types.ObjectId | null;
  changedAt: Date;
  effectiveDate?: Date | null;
}

export interface EmployeeSerializationOptions {
  includeSensitive?: boolean;
  mutate?: boolean;
}

export interface IEmployee extends Document {
  shopId: Types.ObjectId;
  userId?: Types.ObjectId;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  name: string;
  email: string;
  phone?: string;
  department?: string;
  designation?: string;
  role: EmployeeRoleType;
  employmentType: EmploymentTypeValue;
  joiningDate: Date;
  basicSalary: number;
  salary: number;
  salaryFrequency: SalaryFrequencyType;
  status: EmployeeStatusType;
  isActive: boolean;
  reportingManager?: Types.ObjectId | null;
  emergencyContact?: IEmergencyContact;
  address?: IEmployeeAddress;
  skills: string[];
  qualifications: IEmployeeQualification[];
  notes?: string;
  statusHistory: IEmployeeStatusHistoryEntry[];
  statusChangedAt?: Date | null;
  statusChangedBy?: Types.ObjectId | null;
  statusReason?: string;
  resignedAt?: Date | null;
  isDeleted: boolean;
  deletedAt?: Date | null;
  deletedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
  markDeleted(deletedBy?: Types.ObjectId | string | null): void;
  softDelete(deletedBy?: Types.ObjectId | string | null): Promise<this>;
  markRestored(): void;
  restore(): Promise<this>;
  toSafeJSON(): Record<string, unknown>;
  toDetailedJSON(): Record<string, unknown>;
}

/** Normalizes an email address by trimming surrounding whitespace and lowercasing. */
export function normalizeEmployeeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Checks whether an employee email matches the expected email format. */
export function isValidEmployeeEmail(email: string): boolean {
  return EMPLOYEE_VALIDATION.EMAIL_REGEX.test(normalizeEmployeeEmail(email));
}

/** Checks whether an optional phone number is empty or matches valid phone formatting. */
export function isValidEmployeePhone(phone: string): boolean {
  const trimmed = phone.trim();
  return trimmed === "" || EMPLOYEE_VALIDATION.PHONE_REGEX.test(trimmed);
}

/** Checks whether an employee ID matches the normalized identifier pattern. */
export function isValidEmployeeId(employeeId: string): boolean {
  const normalized = employeeId.trim().toUpperCase();
  return EMPLOYEE_VALIDATION.EMPLOYEE_ID_REGEX.test(normalized);
}

/**
 * Produces a safely serialized employee payload by stripping internal Mongoose
 * metadata and, unless `includeSensitive` is true, sensitive PII/compensation fields.
 */
export function sanitizeEmployee<T extends Record<string, unknown>>(
  employee: T,
  options: EmployeeSerializationOptions = {}
): Record<string, unknown> {
  const target: Record<string, unknown> = options.mutate
    ? employee
    : { ...employee };

  delete target.__v;

  if (!options.includeSensitive) {
    for (const field of SENSITIVE_EMPLOYEE_FIELDS) {
      delete target[field];
    }
  }

  return target;
}

function transformEmployeeSerialization(
  _doc: unknown,
  ret: Record<string, unknown>,
  options?: unknown
): Record<string, unknown> {
  const includeSensitive =
    typeof options === "object" &&
    options !== null &&
    "includeSensitive" in options &&
    (options as { includeSensitive?: unknown }).includeSensitive === true;

  return sanitizeEmployee(ret, { includeSensitive, mutate: true });
}

function syncAliasedField(
  doc: IEmployee,
  primary: string,
  legacy: string,
  defaultValue?: string | number
): void {
  const primaryValue = doc.get(primary) as string | number | undefined;
  const legacyValue = doc.get(legacy) as string | number | undefined;
  const primaryModified = doc.isModified(primary);
  const legacyModified = doc.isModified(legacy);

  if (
    primaryValue !== undefined &&
    (primaryModified || !legacyModified || legacyValue === undefined)
  ) {
    doc.set(legacy, primaryValue);
  } else if (legacyValue !== undefined) {
    doc.set(primary, legacyValue);
  } else if (defaultValue !== undefined) {
    doc.set(primary, defaultValue);
    doc.set(legacy, defaultValue);
  }
}

function syncStatusAndActive(doc: IEmployee): void {
  const statusModified = doc.isModified("status");
  const activeModified = doc.isModified("isActive");

  if (doc.status !== undefined && (statusModified || !activeModified)) {
    doc.isActive = doc.status === EmployeeStatus.ACTIVE;
  } else if (doc.isActive !== undefined) {
    doc.status = doc.isActive
      ? EmployeeStatus.ACTIVE
      : EmployeeStatus.INACTIVE;
  } else {
    doc.status = EmployeeStatus.ACTIVE;
    doc.isActive = true;
  }
}

function normalizeSkillsList(skills: unknown): string[] {
  if (!Array.isArray(skills)) {
    return [];
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const item of skills) {
    if (typeof item !== "string") {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed) {
      continue;
    }
    const dedupeKey = trimmed.toLowerCase();
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      normalized.push(trimmed);
    }
  }

  return normalized;
}

function applySoftDeleteFilter(query: Query<unknown, IEmployee>): void {
  const options = query.getOptions() as { includeDeleted?: boolean };
  if (options.includeDeleted) {
    return;
  }

  const filter = query.getFilter();
  if (!Object.prototype.hasOwnProperty.call(filter, "isDeleted")) {
    query.where({ isDeleted: { $ne: true } });
  }
}

const emergencyContactSchema = new Schema<IEmergencyContact>(
  {
    name: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_NAME_LENGTH,
        "Emergency contact name cannot exceed 120 characters",
      ],
      default: "",
    },
    relationship: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Relationship cannot exceed 100 characters",
      ],
      default: "",
    },
    phone: {
      type: String,
      trim: true,
      default: "",
      validate: {
        validator: (value: string | undefined) =>
          value === undefined || isValidEmployeePhone(value),
        message: "Valid emergency contact phone number is required",
      },
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      validate: {
        validator: (value: string | undefined) =>
          value === undefined || value === "" || isValidEmployeeEmail(value),
        message: "Valid emergency contact email is required",
      },
    },
  },
  { _id: false }
);

const addressSchema = new Schema<IEmployeeAddress>(
  {
    street: {
      type: String,
      trim: true,
      maxlength: [200, "Street address cannot exceed 200 characters"],
      default: "",
    },
    city: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "City cannot exceed 100 characters",
      ],
      default: "",
    },
    state: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "State cannot exceed 100 characters",
      ],
      default: "",
    },
    postalCode: {
      type: String,
      trim: true,
      maxlength: [20, "Postal code cannot exceed 20 characters"],
      default: "",
    },
    country: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Country cannot exceed 100 characters",
      ],
      default: "",
    },
  },
  { _id: false }
);

const qualificationSchema = new Schema<IEmployeeQualification>(
  {
    title: {
      type: String,
      required: [true, "Qualification title is required"],
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_NAME_LENGTH,
        "Qualification title cannot exceed 120 characters",
      ],
    },
    institution: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_NAME_LENGTH,
        "Institution cannot exceed 120 characters",
      ],
      default: "",
    },
    fieldOfStudy: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Field of study cannot exceed 100 characters",
      ],
      default: "",
    },
    year: {
      type: Number,
      min: [
        EMPLOYEE_VALIDATION.MIN_QUALIFICATION_YEAR,
        "Qualification year is out of range",
      ],
      max: [
        EMPLOYEE_VALIDATION.MAX_QUALIFICATION_YEAR,
        "Qualification year is out of range",
      ],
      validate: {
        validator: (value: number | undefined) =>
          value === undefined || Number.isInteger(value),
        message: "Qualification year must be an integer",
      },
    },
    credentialId: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Credential ID cannot exceed 100 characters",
      ],
      default: "",
    },
  },
  { _id: false }
);

const statusHistoryEntrySchema = new Schema<IEmployeeStatusHistoryEntry>(
  {
    previousStatus: {
      type: String,
      enum: {
        values: EMPLOYEE_STATUSES,
        message: "Invalid previous employee status",
      },
      default: null,
    },
    newStatus: {
      type: String,
      required: [true, "New employee status is required"],
      enum: {
        values: EMPLOYEE_STATUSES,
        message: "Invalid employee status",
      },
    },
    reason: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_STATUS_REASON_LENGTH,
        "Status reason cannot exceed 500 characters",
      ],
      default: "",
    },
    changedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    changedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    effectiveDate: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const salaryFieldDefinition = {
  type: Number,
  min: [0, "Salary cannot be negative"],
  validate: {
    validator: (value: number | undefined) =>
      value === undefined || Number.isFinite(value),
    message: "Salary must be a finite non-negative number",
  },
};

const employeeSchema = new Schema<IEmployee>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: "Shop",
      required: [true, "shopId is required"],
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    employeeId: {
      type: String,
      required: [true, "Employee ID is required"],
      trim: true,
      uppercase: true,
      validate: {
        validator: (value: string | undefined) =>
          typeof value === "string" && isValidEmployeeId(value),
        message:
          "Employee ID must be 2-50 characters using letters, numbers, hyphens, or underscores",
      },
    },
    employeeCode: {
      type: String,
      required: [true, "Employee code is required"],
      trim: true,
      uppercase: true,
      validate: {
        validator: (value: string | undefined) =>
          typeof value === "string" && isValidEmployeeId(value),
        message:
          "Employee code must be 2-50 characters using letters, numbers, hyphens, or underscores",
      },
    },
    fullName: {
      type: String,
      required: [true, "Full name is required"],
      trim: true,
      minlength: [
        EMPLOYEE_VALIDATION.MIN_NAME_LENGTH,
        "Full name must be at least 2 characters",
      ],
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_NAME_LENGTH,
        "Full name cannot exceed 120 characters",
      ],
    },
    name: {
      type: String,
      required: [true, "Employee name is required"],
      trim: true,
      minlength: [
        EMPLOYEE_VALIDATION.MIN_NAME_LENGTH,
        "Employee name must be at least 2 characters",
      ],
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_NAME_LENGTH,
        "Employee name cannot exceed 120 characters",
      ],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      trim: true,
      lowercase: true,
      validate: {
        validator: (value: string | undefined) =>
          typeof value === "string" && isValidEmployeeEmail(value),
        message: "Valid email is required",
      },
    },
    phone: {
      type: String,
      trim: true,
      default: "",
      validate: {
        validator: (value: string | undefined) =>
          value === undefined || isValidEmployeePhone(value),
        message: "Valid phone number is required",
      },
    },
    department: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Department cannot exceed 100 characters",
      ],
      default: "",
    },
    designation: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_FIELD_LENGTH,
        "Designation cannot exceed 100 characters",
      ],
      default: "",
    },
    role: {
      type: String,
      required: [true, "Role is required"],
      enum: {
        values: EMPLOYEE_ROLES,
        message: "Invalid employee role",
      },
      default: EmployeeRole.STAFF,
    },
    employmentType: {
      type: String,
      required: [true, "Employment type is required"],
      enum: {
        values: EMPLOYMENT_TYPES,
        message: "Invalid employment type",
      },
      default: EmploymentType.FULL_TIME,
    },
    joiningDate: {
      type: Date,
      required: [true, "Joining date is required"],
      default: Date.now,
    },
    basicSalary: {
      ...salaryFieldDefinition,
      required: [true, "Basic salary is required"],
    },
    salary: {
      ...salaryFieldDefinition,
      required: [true, "Salary is required"],
    },
    salaryFrequency: {
      type: String,
      required: [true, "Salary frequency is required"],
      enum: {
        values: SALARY_FREQUENCIES,
        message: "Invalid salary frequency",
      },
      default: SalaryFrequency.MONTHLY,
    },
    status: {
      type: String,
      required: [true, "Employee status is required"],
      enum: {
        values: EMPLOYEE_STATUSES,
        message: "Invalid employee status",
      },
    },
    isActive: {
      type: Boolean,
      required: true,
    },
    reportingManager: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
      validate: {
        validator: function (
          this: IEmployee,
          value: Types.ObjectId | null | undefined
        ): boolean {
          if (!value || !this._id) {
            return true;
          }
          return !value.equals(this._id);
        },
        message: "Employee cannot report to themselves",
      },
    },
    emergencyContact: {
      type: emergencyContactSchema,
    },
    address: {
      type: addressSchema,
    },
    skills: {
      type: [String],
      default: [],
    },
    qualifications: {
      type: [qualificationSchema],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_NOTES_LENGTH,
        "Notes cannot exceed 2000 characters",
      ],
      default: "",
    },
    statusHistory: {
      type: [statusHistoryEntrySchema],
      default: [],
    },
    statusChangedAt: {
      type: Date,
      default: null,
    },
    statusChangedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    statusReason: {
      type: String,
      trim: true,
      maxlength: [
        EMPLOYEE_VALIDATION.MAX_STATUS_REASON_LENGTH,
        "Status reason cannot exceed 500 characters",
      ],
      default: "",
    },
    resignedAt: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: transformEmployeeSerialization,
    },
    toObject: {
      transform: transformEmployeeSerialization,
    },
  }
);

employeeSchema.pre("validate", function () {
  syncAliasedField(this, "employeeId", "employeeCode");
  syncAliasedField(this, "fullName", "name");
  syncAliasedField(this, "basicSalary", "salary", 0);
  syncStatusAndActive(this);

  if (typeof this.email === "string") {
    this.email = normalizeEmployeeEmail(this.email);
  }

  this.skills = normalizeSkillsList(this.skills);
});

employeeSchema.pre("find", function () {
  applySoftDeleteFilter(this);
});

employeeSchema.pre("findOne", function () {
  applySoftDeleteFilter(this);
});

employeeSchema.pre("findOneAndUpdate", function () {
  applySoftDeleteFilter(this);
});

employeeSchema.pre("countDocuments", function () {
  applySoftDeleteFilter(this);
});

employeeSchema.methods.markDeleted = function (
  this: IEmployee,
  deletedBy?: Types.ObjectId | string | null
): void {
  if (
    deletedBy !== undefined &&
    deletedBy !== null &&
    !mongoose.Types.ObjectId.isValid(deletedBy)
  ) {
    throw new Error("Invalid deletedBy user id");
  }

  this.isDeleted = true;
  this.deletedAt = new Date();
  this.deletedBy = deletedBy
    ? typeof deletedBy === "string"
      ? new mongoose.Types.ObjectId(deletedBy)
      : deletedBy
    : null;

  if (this.status === EmployeeStatus.ACTIVE) {
    this.status = EmployeeStatus.INACTIVE;
  }
  this.isActive = false;
};

employeeSchema.methods.softDelete = async function (
  this: IEmployee,
  deletedBy?: Types.ObjectId | string | null
): Promise<IEmployee> {
  this.markDeleted(deletedBy);
  return this.save();
};

employeeSchema.methods.markRestored = function (this: IEmployee): void {
  this.isDeleted = false;
  this.deletedAt = null;
  this.deletedBy = null;
};

employeeSchema.methods.restore = async function (
  this: IEmployee
): Promise<IEmployee> {
  this.markRestored();
  return this.save();
};

employeeSchema.methods.toSafeJSON = function (
  this: IEmployee
): Record<string, unknown> {
  return this.toJSON() as unknown as Record<string, unknown>;
};

employeeSchema.methods.toDetailedJSON = function (
  this: IEmployee
): Record<string, unknown> {
  return this.toJSON({
    includeSensitive: true,
  } as never) as unknown as Record<string, unknown>;
};

employeeSchema.index(
  { shopId: 1, employeeId: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
employeeSchema.index(
  { shopId: 1, employeeCode: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
employeeSchema.index(
  { shopId: 1, email: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
employeeSchema.index({ shopId: 1, department: 1 });
employeeSchema.index({ shopId: 1, status: 1 });
employeeSchema.index({ shopId: 1, isActive: 1 });
employeeSchema.index({ shopId: 1, role: 1 });
employeeSchema.index({ shopId: 1, reportingManager: 1 });
employeeSchema.index({ shopId: 1, isDeleted: 1, status: 1 });

export const Employee: Model<IEmployee> =
  (mongoose.models.Employee as Model<IEmployee> | undefined) ??
  mongoose.model<IEmployee>("Employee", employeeSchema);

export default Employee;
