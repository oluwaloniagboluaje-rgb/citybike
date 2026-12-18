import mongoose, { Schema, type Document } from "mongoose";
import {
  CONCERN_CATEGORIES,
  type ConcernCategory,
  type ConcernStatus,
} from "@/libs/concernCategories";

export interface IConcern extends Document {
  customer: mongoose.Types.ObjectId;
  order: mongoose.Types.ObjectId;
  trackingNumber: string;
  category: ConcernCategory;
  details: string;
  imageUrls: string[];
  adminResponse?: string;
  adminRespondedAt?: Date;
  status: ConcernStatus;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ConcernSchema = new Schema<IConcern>(
  {
    customer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    order: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      index: true,
    },
    trackingNumber: { type: String, required: true, trim: true, index: true },
    category: { type: String, enum: CONCERN_CATEGORIES, required: true },
    details: { type: String, required: true, trim: true, maxlength: 5000 },
    imageUrls: { type: [String], default: [] },
    adminResponse: { type: String, trim: true, maxlength: 5000 },
    adminRespondedAt: Date,
    status: {
      type: String,
      enum: ["open", "resolved"],
      default: "open",
      index: true,
    },
    resolvedAt: Date,
  },
  { timestamps: true }
);

ConcernSchema.index({ customer: 1, createdAt: -1 });
ConcernSchema.index({ status: 1, createdAt: -1 });

const Concern =
  mongoose.models.Concern ||
  mongoose.model<IConcern>("Concern", ConcernSchema);

export default Concern;
