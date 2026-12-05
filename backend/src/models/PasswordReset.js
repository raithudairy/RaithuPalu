
import mongoose from "mongoose";

const passwordResetSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    codeHash: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastSentAt: {
      type: Date,
      required: true,
    },
    deliveryStatus: {
      type: String,
      enum: ["PENDING", "ACTIVE", "FAILED"],
      default: "ACTIVE",
    },
    deliveryAttemptId: {
      type: String,
      default: undefined,
    },
        resetTokenHash: {
      type: String,
      default: undefined,
    },
    resetTokenExpiresAt: {
      type: Date,
      default: undefined,
    },
        cleanupAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// Automatically remove expired reset challenges.
passwordResetSchema.index(
  { cleanupAt: 1 },
  { expireAfterSeconds: 0 }
);

const PasswordReset = mongoose.model(
  "PasswordReset",
  passwordResetSchema
);

export default PasswordReset;
