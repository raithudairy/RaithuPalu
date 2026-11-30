
import mongoose from "mongoose";

const MILK_QUANTITIES = [
  0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2,
];

const MILK_PRICES = [80, 90, 100];

const correctionHistorySchema = new mongoose.Schema(
  {
    oldValues: {
      deliveryDate: { type: Date, required: true },
      session: {
        type: String,
        enum: ["MORNING", "EVENING"],
        required: true,
      },
      quantity: { type: Number, required: true },
      pricePerLitre: { type: Number, required: true },
      amount: { type: Number, required: true },
    },
    newValues: {
      deliveryDate: { type: Date, required: true },
      session: {
        type: String,
        enum: ["MORNING", "EVENING"],
        required: true,
      },
      quantity: { type: Number, required: true },
      pricePerLitre: { type: Number, required: true },
      amount: { type: Number, required: true },
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const milkEntrySchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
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
      enum: MILK_QUANTITIES,
      required: true,
    },

    pricePerLitre: {
      type: Number,
      enum: MILK_PRICES,
      default: 80,
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    correctionHistory: {
      type: [correctionHistorySchema],
      default: [],
    },

    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },

    deletedAt: {
      type: Date,
      default: null,
    },

    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    deletionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

milkEntrySchema.pre("validate", function () {
  if (
    typeof this.quantity === "number" &&
    typeof this.pricePerLitre === "number"
  ) {
    this.amount = Number(
      (this.quantity * this.pricePerLitre).toFixed(2)
    );
  }
});

milkEntrySchema.index(
  {
    customer: 1,
    deliveryDate: 1,
    session: 1,
  },
  {
    unique: true,
    name: "unique_customer_date_session",
    partialFilterExpression: {
      isDeleted: false,
    },
  }
);

const MilkEntry = mongoose.model("MilkEntry", milkEntrySchema);

export default MilkEntry;
