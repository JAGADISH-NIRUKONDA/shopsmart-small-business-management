import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface IPlatformSettings extends Document {
  platformName: string;
  supportEmail: string;
  supportPhone?: string;
  maintenanceMode: boolean;
  defaultCurrency: string;
  createdAt: Date;
  updatedAt: Date;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const platformSettingsSchema = new Schema<IPlatformSettings>(
  {
    platformName: {
      type: String,
      required: [true, "Platform name is required"],
      trim: true,
    },
    supportEmail: {
      type: String,
      required: [true, "Support email is required"],
      lowercase: true,
      trim: true,
      validate: {
        validator: (value: string): boolean => EMAIL_REGEX.test(value),
        message: "Valid support email is required",
      },
    },
    supportPhone: {
      type: String,
      trim: true,
    },
    maintenanceMode: {
      type: Boolean,
      default: false,
    },
    defaultCurrency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      default: "INR",
    },
  },
  {
    timestamps: true,
  }
);

export const PlatformSettings: Model<IPlatformSettings> =
  (mongoose.models.PlatformSettings as Model<IPlatformSettings> | undefined) ??
  mongoose.model<IPlatformSettings>("PlatformSettings", platformSettingsSchema);

export default PlatformSettings;
