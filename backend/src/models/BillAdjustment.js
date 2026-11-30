
import mongoose from "mongoose";

const billAdjustmentSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    originalBill: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bill",
      required: true,
    },
    type: {
      type: String,
      enum: ["CREDIT", "DEBIT"],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: ["PENDING", "APPLIED", "CANCELLED"],
      default: "PENDING",
      required: true,
    },
    appliedToBill: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bill",
      default: null,
    },
    appliedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    creditRemainder: {
      type: Number,
      default: 0,
      min: 0,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    appliedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    appliedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
  },
  { timestamps: true }
);

// Validate adjustment state and financial consistency.
billAdjustmentSchema.pre("validate", function () {
  const hasApplicationMetadata =
    Boolean(this.appliedToBill) ||
    Boolean(this.appliedBy) ||
    Boolean(this.appliedAt);

  const hasCancellationMetadata =
    Boolean(this.cancelledAt) ||
    Boolean(this.cancellationReason);

  if (this.status === "PENDING") {
    if (hasApplicationMetadata || hasCancellationMetadata) {
      this.invalidate(
        "status",
        "Pending adjustments cannot contain application or cancellation metadata."
      );
    }

    if (
      Number(this.appliedAmount || 0) !== 0 ||
      Number(this.creditRemainder || 0) !== 0
    ) {
      this.invalidate(
        "appliedAmount",
        "Pending adjustments cannot contain applied amounts or credit remainders."
      );
    }
  }

  if (this.status === "APPLIED") {
    if (!this.appliedToBill || !this.appliedBy || !this.appliedAt) {
      this.invalidate(
        "status",
        "Applied adjustments require an applied bill, administrator, and application date."
      );
    }

    if (hasCancellationMetadata) {
      this.invalidate(
        "status",
        "Applied adjustments cannot contain cancellation metadata."
      );
    }

    const amountPaise = Math.round(Number(this.amount || 0) * 100);
    const appliedPaise = Math.round(Number(this.appliedAmount || 0) * 100);
    const remainderPaise = Math.round(
      Number(this.creditRemainder || 0) * 100
    );

    if (amountPaise !== appliedPaise + remainderPaise) {
      this.invalidate(
        "appliedAmount",
        "Applied amount and credit remainder must equal the original adjustment amount."
      );
    }
  }

  if (this.status === "CANCELLED") {
    if (
      !this.cancelledAt ||
      typeof this.cancellationReason !== "string" ||
      this.cancellationReason.trim().length < 3
    ) {
      this.invalidate(
        "status",
        "Cancelled adjustments require a cancellation date and reason."
      );
    }

    if (hasApplicationMetadata) {
      this.invalidate(
        "status",
        "Applied adjustments cannot be cancelled."
      );
    }
  }
});

billAdjustmentSchema.index({
  customer: 1,
  status: 1,
  createdAt: -1,
});

billAdjustmentSchema.index({ originalBill: 1 });
billAdjustmentSchema.index({ appliedToBill: 1 });

const BillAdjustment = mongoose.model(
  "BillAdjustment",
  billAdjustmentSchema
);

export default BillAdjustment;
