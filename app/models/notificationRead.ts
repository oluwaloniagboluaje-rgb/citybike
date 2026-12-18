import mongoose, { Schema, type Document } from "mongoose";

export interface INotificationRead extends Document {
  user: mongoose.Types.ObjectId;
  notificationId: string;
  readAt: Date;
}

const NotificationReadSchema = new Schema<INotificationRead>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    notificationId: { type: String, required: true, trim: true, maxlength: 250 },
    readAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

NotificationReadSchema.index(
  { user: 1, notificationId: 1 },
  { unique: true }
);

const NotificationRead =
  mongoose.models.NotificationRead ||
  mongoose.model<INotificationRead>("NotificationRead", NotificationReadSchema);

export default NotificationRead;
