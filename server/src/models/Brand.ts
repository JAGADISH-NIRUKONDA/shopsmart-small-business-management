import mongoose, {
  Schema,
  type Document,
  type Model,
  type Types,
} from "mongoose";

export function toBrandSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface IBrand extends Document {
  shopId: Types.ObjectId;
  name: string;
  slug: string;
  description?: string;
  logoUrl?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const brandSchema = new Schema<IBrand>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: "Shop",
      required: [true, "shopId is required"],
    },
    name: {
      type: String,
      required: [true, "Brand name is required"],
      trim: true,
    },
    slug: {
      type: String,
      required: [true, "Brand slug is required"],
      trim: true,
      lowercase: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    logoUrl: {
      type: String,
      trim: true,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

brandSchema.index({ shopId: 1, slug: 1 }, { unique: true });
brandSchema.index({ shopId: 1, isActive: 1 });

export const Brand: Model<IBrand> =
  (mongoose.models.Brand as Model<IBrand> | undefined) ??
  mongoose.model<IBrand>("Brand", brandSchema);

export default Brand;
