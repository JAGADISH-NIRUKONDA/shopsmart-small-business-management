import mongoose, {
  Schema,
  type Document,
  type Model,
  type Types,
} from "mongoose";

export const StockMovementType = {
  INITIAL: "INITIAL",
  PURCHASE: "PURCHASE",
  SALE: "SALE",
  ADJUSTMENT: "ADJUSTMENT",
  RETURN: "RETURN",
  DAMAGE: "DAMAGE",
} as const;

export type StockMovementTypeValue =
  (typeof StockMovementType)[keyof typeof StockMovementType];

export interface IStockMovement extends Document {
  shopId: Types.ObjectId;
  productId: Types.ObjectId;
  inventoryId?: Types.ObjectId;
  type: StockMovementTypeValue;
  quantityChange: number;
  previousQuantity: number;
  newQuantity: number;
  reason?: string;
  referenceId?: string;
  performedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const stockMovementSchema = new Schema<IStockMovement>(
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
    inventoryId: {
      type: Schema.Types.ObjectId,
      ref: "Inventory",
    },
    type: {
      type: String,
      required: [true, "Movement type is required"],
      enum: {
        values: Object.values(StockMovementType),
        message: "Invalid stock movement type",
      },
    },
    quantityChange: {
      type: Number,
      required: [true, "quantityChange is required"],
    },
    previousQuantity: {
      type: Number,
      required: [true, "previousQuantity is required"],
      min: [0, "previousQuantity cannot be negative"],
    },
    newQuantity: {
      type: Number,
      required: [true, "newQuantity is required"],
      min: [0, "newQuantity cannot be negative"],
    },
    reason: {
      type: String,
      trim: true,
      default: "",
    },
    referenceId: {
      type: String,
      trim: true,
    },
    performedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

stockMovementSchema.index({ shopId: 1, productId: 1, createdAt: -1 });
stockMovementSchema.index({ shopId: 1, type: 1, createdAt: -1 });

export const StockMovement: Model<IStockMovement> =
  (mongoose.models.StockMovement as Model<IStockMovement> | undefined) ??
  mongoose.model<IStockMovement>("StockMovement", stockMovementSchema);

export default StockMovement;
