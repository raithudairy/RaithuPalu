
import mongoose from "mongoose";

const paymentAllocationSchema = new mongoose.Schema(
  {
    bill: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bill",
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    amountReceived: {
      type: Number,
      required: true,
      min: 0.01,
    },
    paymentDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    paymentMethod: {
      type: String,
      enum: ["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "OTHER"],
      required: true,
    },
    receiptReference: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      required: true,
    },
    allocations: {
      type: [paymentAllocationSchema],
      default: [],
    },
    unallocatedAmount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "REVERSED"],
      default: "ACTIVE",
      required: true,
    },
    reversalReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    reversedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reversedAt: {
      type: Date,
      default: null,
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

// Keep payment allocations within the received payment amount.
paymentSchema.pre("validate", function () {
  const allocated = this.allocations.reduce(
    (total, allocation) => total + Number(allocation.amount || 0),
    0
  );

  const remaining = Number(
    (this.amountReceived - allocated).toFixed(2)
  );

  if (remaining < -0.001) {
    this.invalidate(
      "allocations",
      "Allocated payment cannot exceed the amount received."
    );
    return;
  }

  this.unallocatedAmount = Math.max(0, remaining);

  // Reversed payments must have complete reversal metadata.
  if (this.status === "REVERSED") {
    if (
      typeof this.reversalReason !== "string" ||
      this.reversalReason.trim().length < 3
    ) {
      this.invalidate(
        "reversalReason",
        "A reversal reason of at least 3 characters is required."
      );
    }

    if (!this.reversedBy) {
      this.invalidate(
        "reversedBy",
        "The administrator who reversed the payment is required."
      );
    }

    if (
      !this.reversedAt ||
      Number.isNaN(new Date(this.reversedAt).getTime())
    ) {
      this.invalidate(
        "reversedAt",
        "A valid payment reversal date is required."
      );
    }
  }

  // Active payments must not contain reversal metadata.
  if (this.status === "ACTIVE") {
    if (
      this.reversalReason ||
      this.reversedBy ||
      this.reversedAt
    ) {
      this.invalidate(
        "status",
        "Active payments cannot contain reversal metadata."
      );
    }
  }
});

paymentSchema.index(
  { idempotencyKey: 1 },
  { unique: true, sparse: true }
);

paymentSchema.index({ customer: 1, paymentDate: -1 });
paymentSchema.index({ "allocations.bill": 1 });

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
