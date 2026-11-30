import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    recipientRole: { type: String, enum: ["ADMIN", "CUSTOMER"], required: true },
    type: {
      type: String,
      enum: [
        "MILK_ENTRY_CREATED", "MILK_ENTRY_UPDATED", "MILK_ENTRY_DELETED",
        "BILL_GENERATED", "BILL_UPDATED", "PAYMENT_RECORDED",
        "PAYMENT_REVERSED", "CREDIT_APPLIED", "PROFILE_UPDATED", "SYSTEM",
      ],
      default: "SYSTEM",
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    readAt: { type: Date, default: null },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("Notification", notificationSchema);
