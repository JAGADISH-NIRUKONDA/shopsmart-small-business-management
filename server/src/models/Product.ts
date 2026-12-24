import mongoose, {
  Schema,
  type Document,
  type Model,
  type Types,
} from "mongoose";

export const BARCODE_REGEX = /^[A-Za-z0-9-]{4,32}$/;

export function isValidBarcode(value: string): boolean {
  const trimmed = value.trim();
  return BARCODE_REGEX.test(trimmed);
}

export interface IProduct extends Document {
  shopId: Types.ObjectId;
  name: string;
  sku: string;
  barcode?: string;
  description?: string;
  categoryId?: Types.ObjectId;
  brandId?: Types.ObjectId;
  price: number;
  costPrice: number;
  taxRate: number;
  unit: string;
  images: string[];
  lowStockThreshold: number;
  isActive: boolean;
  isArchived: boolean;
  archivedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const productSchema = new Schema<IProduct>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: "Shop",
      required: [true, "shopId is required"],
    },
    name: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
    },
    sku: {
      type: String,
      required: [true, "SKU is required"],
      trim: true,
      uppercase: true,
    },
    barcode: {
      type: String,
      trim: true,
      validate: {
        validator: (value: string | undefined) =>
          value === undefined || value === "" || isValidBarcode(value),
        message: "Barcode must be 4-32 alphanumeric characters or hyphens",
      },
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
    },
    brandId: {
      type: Schema.Types.ObjectId,
      ref: "Brand",
    },
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: [0, "Price cannot be negative"],
    },
    costPrice: {
      type: Number,
      default: 0,
      min: [0, "Cost price cannot be negative"],
    },
    taxRate: {
      type: Number,
      default: 0,
      min: [0, "Tax rate cannot be negative"],
      max: [100, "Tax rate cannot exceed 100"],
    },
    unit: {
      type: String,
      trim: true,
      default: "pcs",
    },
    images: {
      type: [String],
      default: [],
    },
    lowStockThreshold: {
      type: Number,
      default: 10,
      min: [0, "Low stock threshold cannot be negative"],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

productSchema.index({ shopId: 1, sku: 1 }, { unique: true });
productSchema.index(
  { shopId: 1, barcode: 1 },
  {
    unique: true,
    partialFilterExpression: { barcode: { $type: "string" } },
  }
);
productSchema.index({ shopId: 1, isActive: 1, isArchived: 1 });
productSchema.index({ shopId: 1, categoryId: 1 });
productSchema.index({ shopId: 1, brandId: 1 });
productSchema.index({ shopId: 1, name: "text", sku: "text", description: "text" });

export const Product: Model<IProduct> =
  (mongoose.models.Product as Model<IProduct> | undefined) ??
  mongoose.model<IProduct>("Product", productSchema);

export default Product;
