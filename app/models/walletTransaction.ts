import mongoose, { Document, Schema, Types } from "mongoose";

export type WalletTransactionType =
  | "top_up"
  | "delivery_payment"
  | "referral_reward"
  | "refund";

export type WalletTransactionStatus =
  | "pending"
  | "completed"
  | "failed";

export interface IWalletTransaction extends Document {
  user: Types.ObjectId;
  type: WalletTransactionType;
  status: WalletTransactionStatus;
  amountKobo: number;
  reference: string;
  order?: Types.ObjectId;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

const WalletTransactionSchema = new Schema<IWalletTransaction>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ["top_up", "delivery_payment", "referral_reward", "refund"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "completed", "failed"],
      required: true,
      default: "pending",
    },
    amountKobo: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    reference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    order: {
      type: Schema.Types.ObjectId,
      ref: "Order",
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
  },
  { timestamps: true }
);

const WalletTransaction =
  mongoose.models.WalletTransaction ||
  mongoose.model<IWalletTransaction>(
    "WalletTransaction",
    WalletTransactionSchema
  );

export default WalletTransaction;