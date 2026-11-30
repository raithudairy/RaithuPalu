
import mongoose from "mongoose";

const billMilkEntrySchema = new mongoose.Schema(
  {
    milkEntry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MilkEntry",
      required: true,
    },
    deliveryDate: {
      type: Date,
      required: true,
    },
    session: {
      type: String,
      enum: ["MORNING", "EVENING"],
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 0,
    },
    pricePerLitre: {
      type: Number,
      required: true,
      min: 0,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

const billAdjustmentSchema = new mongoose.Schema(
  {
    adjustment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BillAdjustment",
    },
    type: {
      type: String,
      enum: ["CREDIT", "DEBIT"],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { _id: false }
);

const billSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    billingMonth: {
      type: Number,
      required: true,
      min: 1,
      max: 12,
    },
    billingYear: {
      type: Number,
      required: true,
      min: 2000,
    },
    periodStart: {
      type: Date,
      required: true,
    },
    periodEnd: {
      type: Date,
      required: true,
    },
    milkEntries: {
      type: [billMilkEntrySchema],
      default: [],
    },
    milkCharges: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    openingBalanceSnapshot: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    adjustments: {
      type: [billAdjustmentSchema],
      default: [],
    },
    adjustmentTotal: {
      type: Number,
      default: 0,
    },
    periodAmountDue: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    statementTotalDue: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    creditGenerated: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalPaid: {
      type: Number,
      default: 0,
      min: 0,
    },
    creditApplied: {
      type: Number,
      default: 0,
      min: 0,
    },
    balanceDue: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ["UNPAID", "PARTIALLY_PAID", "PAID"],
      default: "UNPAID",
      required: true,
    },
    generatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

billSchema.pre("validate", function () {
  const milkCharges = this.milkEntries.reduce(
    (total, entry) => total + Number(entry.amount || 0),
    0
  );

  this.milkCharges = Number(milkCharges.toFixed(2));

  const netPeriodAmount =
    this.milkCharges + Number(this.adjustmentTotal || 0);

  this.creditGenerated = Number(Math.max(0, -netPeriodAmount).toFixed(2));
  this.periodAmountDue = Number(Math.max(0, netPeriodAmount).toFixed(2));

  this.statementTotalDue = Number(
    (this.openingBalanceSnapshot + this.periodAmountDue).toFixed(2)
  );

  this.balanceDue = Number(
    Math.max(
      0,
      this.periodAmountDue -
        Number(this.totalPaid || 0) -
        Number(this.creditApplied || 0)
    ).toFixed(2)
  );

  if (this.balanceDue === 0) {
    this.status = "PAID";
  } else if (
    Number(this.totalPaid || 0) > 0 ||
    Number(this.creditApplied || 0) > 0
  ) {
    this.status = "PARTIALLY_PAID";
  } else {
    this.status = "UNPAID";
  }
});

billSchema.index(
  { customer: 1, billingYear: 1, billingMonth: 1 },
  { unique: true }
);

const Bill = mongoose.model("Bill", billSchema);

export default Bill;
