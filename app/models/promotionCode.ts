import mongoose, { Document, Schema, Types } from "mongoose";

export type PromotionDiscountType = "percentage" | "fixed";

export interface IPromotionCode extends Document {
  code: string;
  discountType: PromotionDiscountType;
  discountValue: number;
  expiresAt?: Date;
  maxUses?: number;
  usageCount: number;
  isActive: boolean;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const PromotionCodeSchema = new Schema<IPromotionCode>(
  {
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 24,
      match: /^[A-Z0-9_-]+$/,
      unique: true,
    },
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
    },
    discountValue: {
      type: Number,
      required: true,
      min: 0.01,
    },
    expiresAt: Date,
    maxUses: {
      type: Number,
      min: 1,
      validate: Number.isSafeInteger,
    },
    usageCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

const PromotionCode =
  mongoose.models.PromotionCode ||
  mongoose.model<IPromotionCode>("PromotionCode", PromotionCodeSchema);

export default PromotionCode;
