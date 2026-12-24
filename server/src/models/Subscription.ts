import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const SubscriptionPlan = {
  FREE: "FREE",
  BASIC: "BASIC",
  PRO: "PRO",
  ENTERPRISE: "ENTERPRISE",
} as const;

export type SubscriptionPlanType =
  (typeof SubscriptionPlan)[keyof typeof SubscriptionPlan];

export const BillingPeriod = {
  MONTHLY: "MONTHLY",
  YEARLY: "YEARLY",
} as const;

export type BillingPeriodType =
  (typeof BillingPeriod)[keyof typeof BillingPeriod];

export const SubscriptionStatus = {
  ACTIVE: "ACTIVE",
  EXPIRED: "EXPIRED",
  CANCELLED: "CANCELLED",
  PENDING: "PENDING",
} as const;

export type SubscriptionStatusType =
  (typeof SubscriptionStatus)[keyof typeof SubscriptionStatus];

export interface ISubscription extends Document {
  shopId: Types.ObjectId;
  plan: SubscriptionPlanType;
  amount: number;
  billingPeriod: BillingPeriodType;
  startDate: Date;
  endDate: Date;
  status: SubscriptionStatusType;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<ISubscription>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: "Shop",
      required: [true, "shopId is required"],
    },
    plan: {
      type: String,
      required: [true, "Subscription plan is required"],
      enum: {
        values: Object.values(SubscriptionPlan),
        message: "Invalid subscription plan",
      },
    },
    amount: {
      type: Number,
      required: [true, "Billing amount is required"],
      min: [0, "Billing amount cannot be negative"],
    },
    billingPeriod: {
      type: String,
      required: [true, "Billing period is required"],
      enum: {
        values: Object.values(BillingPeriod),
        message: "Invalid billing period",
      },
    },
    startDate: {
      type: Date,
      required: [true, "Start date is required"],
    },
    endDate: {
      type: Date,
      required: [true, "End date is required"],
      validate: {
        validator: function (this: unknown, value: Date): boolean {
          const startDate = (this as { startDate?: Date }).startDate;
          return !startDate || value > startDate;
        },
        message: "End date must be after start date",
      },
    },
    status: {
      type: String,
      required: true,
      enum: {
        values: Object.values(SubscriptionStatus),
        message: "Invalid subscription status",
      },
      default: SubscriptionStatus.ACTIVE,
    },
  },
  {
    timestamps: true,
  }
);

subscriptionSchema.index({ shopId: 1, status: 1 });
subscriptionSchema.index({ endDate: 1 });

export const Subscription: Model<ISubscription> =
  (mongoose.models.Subscription as Model<ISubscription> | undefined) ??
  mongoose.model<ISubscription>("Subscription", subscriptionSchema);

export default Subscription;
