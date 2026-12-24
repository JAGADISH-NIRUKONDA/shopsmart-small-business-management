import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const UserRole = {
  SUPER_ADMIN: "SUPER_ADMIN",
  SHOP_OWNER: "SHOP_OWNER",
  EMPLOYEE: "EMPLOYEE",
  CASHIER: "CASHIER",
  INVENTORY_MANAGER: "INVENTORY_MANAGER",
  SALES_MANAGER: "SALES_MANAGER",
  PURCHASE_MANAGER: "PURCHASE_MANAGER",
  ACCOUNTANT: "ACCOUNTANT",
  CUSTOMER: "CUSTOMER",
} as const;

export type UserRoleType = (typeof UserRole)[keyof typeof UserRole];

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  phone?: string;
  role: UserRoleType;
  permissions: string[];
  shopId?: Types.ObjectId;
  isActive: boolean;
  isEmailVerified: boolean;
  passwordResetTokenHash?: string;
  passwordResetExpiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

function stripPasswordHash(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret.passwordHash;
  delete ret.passwordResetTokenHash;
  delete ret.passwordResetExpiresAt;
  return ret;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: [true, "Password hash is required"],
      select: false,
    },
    phone: {
      type: String,
      trim: true,
    },
    role: {
      type: String,
      required: [true, "Role is required"],
      enum: {
        values: Object.values(UserRole),
        message: "Invalid user role",
      },
    },
    permissions: {
      type: [String],
      default: [],
    },
    shopId: {
      type: Schema.Types.ObjectId,
      ref: "Shop",
      required: [
        function (this: IUser): boolean {
          return this.role !== UserRole.SUPER_ADMIN;
        },
        "shopId is required for non-SUPER_ADMIN roles",
      ],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
    },
    passwordResetExpiresAt: {
      type: Date,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: stripPasswordHash,
    },
    toObject: {
      transform: stripPasswordHash,
    },
  }
);

userSchema.index({ shopId: 1 });
userSchema.index({ shopId: 1, role: 1 });

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser> | undefined) ??
  mongoose.model<IUser>("User", userSchema);

export default User;
