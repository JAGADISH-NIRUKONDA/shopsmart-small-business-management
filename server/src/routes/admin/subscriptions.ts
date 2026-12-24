import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { authenticateJwt, requireRole } from "../../middleware/auth.js";
import {
  Subscription,
  SubscriptionStatus,
} from "../../models/Subscription.js";
import { UserRole } from "../../models/User.js";

const updateSubscriptionStatusSchema = z.object({
  status: z.enum(
    [
      SubscriptionStatus.ACTIVE,
      SubscriptionStatus.EXPIRED,
      SubscriptionStatus.CANCELLED,
      SubscriptionStatus.PENDING,
    ],
    {
      error: "Invalid subscription status",
    }
  ),
});

const subscriptionsRouter = Router();

subscriptionsRouter.use(authenticateJwt, requireRole(UserRole.SUPER_ADMIN));

subscriptionsRouter.patch(
  "/:subscriptionId/status",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const subscriptionId = String(request.params.subscriptionId ?? "");
      if (!mongoose.Types.ObjectId.isValid(subscriptionId)) {
        response.status(400).json({ error: "Invalid subscription ID" });
        return;
      }

      const parsed = updateSubscriptionStatusSchema.safeParse(request.body);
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

      const subscription = await Subscription.findByIdAndUpdate(
        subscriptionId,
        { $set: { status: parsed.data.status } },
        { new: true, runValidators: true }
      ).lean();

      if (!subscription) {
        response.status(404).json({ error: "Subscription not found" });
        return;
      }

      response.status(200).json({
        subscription: {
          id: subscription._id.toString(),
          shopId: subscription.shopId.toString(),
          plan: subscription.plan,
          amount: subscription.amount,
          billingPeriod: subscription.billingPeriod,
          startDate: subscription.startDate,
          endDate: subscription.endDate,
          status: subscription.status,
          createdAt: subscription.createdAt,
          updatedAt: subscription.updatedAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default subscriptionsRouter;
