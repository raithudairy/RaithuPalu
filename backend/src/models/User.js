
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

// Allowed milk quantities in litres
const MILK_QUANTITIES = [
  0.25,
  0.5,
  0.75,
  1,
  1.25,
  1.5,
  1.75,
  2,
];

// Customer's regular morning and evening milk schedule
const milkScheduleSchema = new mongoose.Schema(
  {
    morning: {
      type: Number,
      enum: MILK_QUANTITIES,
      default: null,
    },
    evening: {
      type: Number,
      enum: MILK_QUANTITIES,
      default: null,
    },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },

    mobile: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    email: {
      type: String,
      lowercase: true,
      trim: true,
      default: undefined,
    },

    emailVerified: {
      type: Boolean,
      default: false,
    },

    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,
    },

    role: {
      type: String,
      enum: ["ADMIN", "CUSTOMER"],
      default: "CUSTOMER",
      required: true,
    },

    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
      required: true,
    },

    tokenVersion: {
      type: Number,
      default: 0,
      min: 0,
    },

    milkSchedule: {
      type: milkScheduleSchema,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving when it has been changed
userSchema.pre("save", async function () {
  if (!this.isModified("password")) {
    return;
  }

  this.password = await bcrypt.hash(this.password, 12);
});

// Compare entered password with stored bcrypt hash
userSchema.methods.comparePassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

// Never expose password or internal version field in JSON responses
userSchema.set("toJSON", {
  transform: function (doc, ret) {
    delete ret.password;
    delete ret.__v;
    delete ret.tokenVersion;
    return ret;
  },
});

const User = mongoose.model("User", userSchema);

export default User;
