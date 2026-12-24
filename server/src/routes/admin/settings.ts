import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { authenticateJwt, requireRole } from "../../middleware/auth.js";
import { PlatformSettings } from "../../models/PlatformSettings.js";
import { UserRole } from "../../models/User.js";

const updateSettingsSchema = z
  .object({
    platformName: z
      .string()
      .trim()
      .min(1, "Platform name cannot be empty")
      .optional(),
    supportEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("Valid support email is required")
      .optional(),
    supportPhone: z
      .string()
      .trim()
      .min(1, "Support phone cannot be empty")
      .optional(),
    maintenanceMode: z.boolean().optional(),
    defaultCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .min(3, "Currency code must be at least 3 characters")
      .max(5, "Currency code must be at most 5 characters")
      .optional(),
  })
  .refine(
    (data) =>
      data.platformName !== undefined ||
      data.supportEmail !== undefined ||
      data.supportPhone !== undefined ||
      data.maintenanceMode !== undefined ||
      data.defaultCurrency !== undefined,
    "At least one setting field must be provided"
  );

const DEFAULT_SETTINGS = {
  platformName: "ShopSmart",
  supportEmail: "support@shopsmart.com",
  maintenanceMode: false,
  defaultCurrency: "INR",
};

const settingsRouter = Router();

settingsRouter.use(authenticateJwt, requireRole(UserRole.SUPER_ADMIN));

settingsRouter.get(
  "/",
  async (_request: Request, response: Response, next: NextFunction) => {
    try {
      let settings = await PlatformSettings.findOne();
      if (!settings) {
        settings = await PlatformSettings.create(DEFAULT_SETTINGS);
      }

      response.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  }
);

settingsRouter.patch(
  "/",
  async (request: Request, response: Response, next: NextFunction) => {
    try {
      const parsed = updateSettingsSchema.safeParse(request.body);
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

      let settings = await PlatformSettings.findOne();
      if (!settings) {
        settings = new PlatformSettings(DEFAULT_SETTINGS);
      }

      if (parsed.data.platformName !== undefined) {
        settings.platformName = parsed.data.platformName;
      }
      if (parsed.data.supportEmail !== undefined) {
        settings.supportEmail = parsed.data.supportEmail;
      }
      if (parsed.data.supportPhone !== undefined) {
        settings.supportPhone = parsed.data.supportPhone;
      }
      if (parsed.data.maintenanceMode !== undefined) {
        settings.maintenanceMode = parsed.data.maintenanceMode;
      }
      if (parsed.data.defaultCurrency !== undefined) {
        settings.defaultCurrency = parsed.data.defaultCurrency;
      }

      await settings.save();

      response.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  }
);

export default settingsRouter;
