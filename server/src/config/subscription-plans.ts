import {
  BillingPeriod,
  SubscriptionPlan,
  type BillingPeriodType,
  type SubscriptionPlanType,
} from "../models/Subscription.js";

export interface SubscriptionPlanLimits {
  maxProducts: number | null;
  maxEmployees: number | null;
}

export interface SubscriptionPlanConfig {
  plan: SubscriptionPlanType;
  name: string;
  currency: "INR";
  pricing: Readonly<Record<BillingPeriodType, number>>;
  limits: SubscriptionPlanLimits;
  features: readonly string[];
}

export const SUBSCRIPTION_PLANS: Readonly<
  Record<SubscriptionPlanType, SubscriptionPlanConfig>
> = {
  [SubscriptionPlan.FREE]: {
    plan: SubscriptionPlan.FREE,
    name: "Free",
    currency: "INR",
    pricing: {
      [BillingPeriod.MONTHLY]: 0,
      [BillingPeriod.YEARLY]: 0,
    },
    limits: {
      maxProducts: 50,
      maxEmployees: 1,
    },
    features: ["Basic inventory management", "Basic sales reports"],
  },
  [SubscriptionPlan.BASIC]: {
    plan: SubscriptionPlan.BASIC,
    name: "Basic",
    currency: "INR",
    pricing: {
      [BillingPeriod.MONTHLY]: 499,
      [BillingPeriod.YEARLY]: 4999,
    },
    limits: {
      maxProducts: 500,
      maxEmployees: 3,
    },
    features: [
      "Inventory management",
      "Sales reports",
      "Purchase management",
    ],
  },
  [SubscriptionPlan.PRO]: {
    plan: SubscriptionPlan.PRO,
    name: "Pro",
    currency: "INR",
    pricing: {
      [BillingPeriod.MONTHLY]: 999,
      [BillingPeriod.YEARLY]: 9999,
    },
    limits: {
      maxProducts: 2000,
      maxEmployees: 10,
    },
    features: [
      "Advanced inventory management",
      "Advanced sales reports",
      "Purchase management",
      "Advanced analytics",
      "Priority support",
    ],
  },
  [SubscriptionPlan.ENTERPRISE]: {
    plan: SubscriptionPlan.ENTERPRISE,
    name: "Enterprise",
    currency: "INR",
    pricing: {
      [BillingPeriod.MONTHLY]: 2499,
      [BillingPeriod.YEARLY]: 24999,
    },
    limits: {
      maxProducts: null,
      maxEmployees: null,
    },
    features: [
      "Advanced inventory management",
      "Advanced sales reports",
      "Purchase management",
      "Advanced analytics",
      "Priority support",
      "Multi-shop management",
    ],
  },
};

export const SUBSCRIPTION_PLAN_LIST: readonly SubscriptionPlanConfig[] =
  Object.values(SUBSCRIPTION_PLANS);
