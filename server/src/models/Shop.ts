import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const ShopStatus = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
} as const;

export type ShopStatusType = (typeof ShopStatus)[keyof typeof ShopStatus];

export interface IShop extends Document {
  name: string;
  shopCode: string;
  owner: Types.ObjectId;
  email?: string;
  phone?: string;
  address?: string;
  status: ShopStatusType;
  createdAt: Date;
  updatedAt: Date;
}

const shopSchema = new Schema<IShop>(
  {
    name: {
      type: String,
      required: [true, "Shop name is required"],
      trim: true,
    },
    shopCode: {
      type: String,
      required: [true, "Shop code is required"],
      unique: true,
      uppercase: true,
      trim: true,
    },
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Shop owner is required"],
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    address: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      required: true,
      enum: {
        values: Object.values(ShopStatus),
        message: "Invalid shop status",
      },
      default: ShopStatus.ACTIVE,
    },
  },
  {
    timestamps: true,
  }
);

shopSchema.index({ owner: 1 });
shopSchema.index({ status: 1 });

export const Shop: Model<IShop> =
  (mongoose.models.Shop as Model<IShop> | undefined) ??
  mongoose.model<IShop>("Shop", shopSchema);

export default Shop;
