
import mongoose from "mongoose";

const customerCreditTransactionSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerAccount",
      required: true,
    },

    type: {
      type: String,
      enum: ["CREDIT", "DEBIT"],
      required: true,
    },

    source: {
      type: String,
      enum: [
        "PAYMENT_OVERPAYMENT",
        "BILL_ADJUSTMENT",
        "BILL_APPLICATION",
        "MANUAL_CORRECTION",
      ],
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },

    referencePayment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
    },

    referenceAdjustment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BillAdjustment",
      default: null,
    },

    referenceBill: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bill",
      default: null,
    },

    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    transactionDate: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Transaction history indexes.
customerCreditTransactionSchema.index({
  customer: 1,
  transactionDate: -1,
});

customerCreditTransactionSchema.index({
  referencePayment: 1,
});

customerCreditTransactionSchema.index({
  referenceAdjustment: 1,
});

// Prevent duplicate overpayment credit transactions.
customerCreditTransactionSchema.index(
  {
    referencePayment: 1,
    source: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      source: "PAYMENT_OVERPAYMENT",
      referencePayment: { $type: "objectId" },
    },
  }
);

// Prevent duplicate adjustment credit transactions.
customerCreditTransactionSchema.index(
  {
    referenceAdjustment: 1,
    source: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      source: "BILL_ADJUSTMENT",
      referenceAdjustment: { $type: "objectId" },
    },
  }
);

const CustomerCreditTransaction = mongoose.model(
  "CustomerCreditTransaction",
  customerCreditTransactionSchema
);

export default CustomerCreditTransaction;
