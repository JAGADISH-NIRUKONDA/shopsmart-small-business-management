import mongoose, {
  Schema,
  type Document,
  type Model,
  type Types,
} from "mongoose";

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

export interface IEmployee extends Document {
  shopId: Types.ObjectId;
  userId?: Types.ObjectId;
  employeeCode: string;
  name: string;
  email: string;
  phone?: string;
  designation?: string;
  department?: string;
  role: EmployeeRoleType;
  salary: number;
  joiningDate: Date;
  isActive: boolean;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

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
    employeeCode: {
      type: String,
      required: [true, "Employee code is required"],
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: [true, "Employee name is required"],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    designation: {
      type: String,
      trim: true,
      default: "",
    },
    department: {
      type: String,
      trim: true,
      default: "",
    },
    role: {
      type: String,
      required: [true, "Role is required"],
      enum: {
        values: Object.values(EmployeeRole),
        message: "Invalid employee role",
      },
      default: EmployeeRole.STAFF,
    },
    salary: {
      type: Number,
      default: 0,
      min: [0, "Salary cannot be negative"],
    },
    joiningDate: {
      type: Date,
      default: Date.now,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    notes: {
      type: String,
      trim: true,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

employeeSchema.index({ shopId: 1, email: 1 }, { unique: true });
employeeSchema.index({ shopId: 1, employeeCode: 1 }, { unique: true });
employeeSchema.index({ shopId: 1, isActive: 1 });
employeeSchema.index({ shopId: 1, role: 1 });

export const Employee: Model<IEmployee> =
  (mongoose.models.Employee as Model<IEmployee> | undefined) ??
  mongoose.model<IEmployee>("Employee", employeeSchema);

export default Employee;
