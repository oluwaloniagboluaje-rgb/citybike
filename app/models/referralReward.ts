import mongoose, { Document, Schema, Types } from "mongoose";

export type ReferralRewardStatus =
  | "pending"
  | "approved"
  | "rejected";

export interface IReferralReward extends Document {
  referrer: Types.ObjectId;
  referredCustomer: Types.ObjectId;
  eligibleDeliveryCount: number;
  amountKobo: number;
  status: ReferralRewardStatus;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  reviewNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ReferralRewardSchema = new Schema<IReferralReward>(
  {
    referrer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    referredCustomer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    eligibleDeliveryCount: {
      type: Number,
      required: true,
      min: 5,
    },
    amountKobo: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      required: true,
      index: true,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,
    reviewNote: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  { timestamps: true }
);

const ReferralReward =
  mongoose.models.ReferralReward ||
  mongoose.model<IReferralReward>("ReferralReward", ReferralRewardSchema);

export default ReferralReward;
