import mongoose, {
  Schema,
  type Document,
  type Model,
  type Types,
} from "mongoose";

export interface IInventory extends Document {
  shopId: Types.ObjectId;
  productId: Types.ObjectId;
  quantity: number;
  reservedQuantity: number;
  reorderLevel: number;
  location?: string;
  lastRestockedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const inventorySchema = new Schema<IInventory>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: "Shop",
      required: [true, "shopId is required"],
    },
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: [true, "productId is required"],
    },
    quantity: {
      type: Number,
      required: [true, "quantity is required"],
      default: 0,
      min: [0, "Quantity cannot be negative"],
    },
    reservedQuantity: {
      type: Number,
      default: 0,
      min: [0, "Reserved quantity cannot be negative"],
    },
    reorderLevel: {
      type: Number,
      default: 10,
      min: [0, "Reorder level cannot be negative"],
    },
    location: {
      type: String,
      trim: true,
      default: "",
    },
    lastRestockedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

inventorySchema.index({ shopId: 1, productId: 1 }, { unique: true });
inventorySchema.index({ shopId: 1, quantity: 1 });
inventorySchema.index({ shopId: 1, quantity: 1, reorderLevel: 1 });

export const Inventory: Model<IInventory> =
  (mongoose.models.Inventory as Model<IInventory> | undefined) ??
  mongoose.model<IInventory>("Inventory", inventorySchema);

export default Inventory;
