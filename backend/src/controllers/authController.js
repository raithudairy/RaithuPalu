import mongoose from "mongoose";
import User from "../models/User.js";
import CustomerAccount from "../models/CustomerAccount.js";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import PasswordReset from "../models/PasswordReset.js";
import { sendPasswordResetCode } from "../services/emailService.js";

const isValidPasswordLength = (password) => {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    Buffer.byteLength(password, "utf8") <= 72
  );
};

// Generate JWT token
const generateToken = (user) => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is missing from environment variables");
  }

  return jwt.sign(
    {
  userId: user._id,
  role: user.role,
  tokenVersion: user.tokenVersion ?? 0,
},
    process.env.JWT_SECRET,
    { expiresIn: "1d" }
  );
};

// Register a new customer
export const registerCustomer = async (req, res) => {
  let session;

  try {
    const {
      fullName,
      mobile,
      password,
      confirmPassword,
      email,
    } = req.body || {};

    // Required field validation
    if (!fullName || !mobile || !password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required fields.",
      });
    }

    if (
      typeof fullName !== "string" ||
      typeof mobile !== "string" ||
      typeof password !== "string" ||
      typeof confirmPassword !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration data.",
      });
    }

    const normalizedName = fullName.trim();
    const normalizedMobile = mobile.trim();

    if (normalizedName.length < 2 || normalizedName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Full name must contain 2 to 100 characters.",
      });
    }

    if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit Indian mobile number.",
      });
    }

if (!isValidPasswordLength(password)) {
  return res.status(400).json({
    success: false,
    message: "Password must contain at least 8 characters and cannot exceed 72 UTF-8 bytes.",
  });
}

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match.",
      });
    }

    let normalizedEmail;

    if (email) {
      if (typeof email !== "string") {
        return res.status(400).json({
          success: false,
          message: "Please enter a valid email address.",
        });
      }

      normalizedEmail = email.trim().toLowerCase();

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailPattern.test(normalizedEmail)) {
        return res.status(400).json({
          success: false,
          message: "Please enter a valid email address.",
        });
      }
    }

    session = await mongoose.startSession();

    let user;
    let token;

    await session.withTransaction(async () => {
      // Check whether mobile number already exists.
      const existingUser = await User.findOne({
        mobile: normalizedMobile,
      }).session(session);

      if (existingUser) {
        const error = new Error(
          "This mobile number is already registered."
        );
        error.statusCode = 409;
        throw error;
      }

      // Create customer.
      [user] = await User.create(
        [
          {
            fullName: normalizedName,
            mobile: normalizedMobile,
            email: normalizedEmail,
            password,
            role: "CUSTOMER",
            status: "ACTIVE",
          },
        ],
        { session }
      );

      // Create the customer's credit account in the same transaction.
      await CustomerAccount.create(
        [
          {
            customer: user._id,
            availableCredit: 0,
            currency: "INR",
          },
        ],
        { session }
      );

      // Generate token before committing.
      token = generateToken(user);
    });

    return res.status(201).json({
      success: true,
      message: "Customer registered successfully.",
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        mobile: user.mobile,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    console.error("Registration error:", error);

    if (error.statusCode === 409) {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }

    if (
      error.code === 11000 &&
      (error.keyPattern?.mobile || error.keyValue?.mobile)
    ) {
      return res.status(409).json({
        success: false,
        message: "This mobile number is already registered.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Registration failed.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

// Customer login
export const loginUser = async (req, res) => {
  try {
    const { mobile, password } = req.body || {};

    if (!mobile || !password) {
      return res.status(400).json({
        success: false,
        message: "Mobile number and password are required.",
      });
    }

    if (typeof mobile !== "string" || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Invalid login credentials.",
      });
    }

    const normalizedMobile = mobile.trim();

    if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit Indian mobile number.",
      });
    }

    // Explicitly select password because the User model hides it by default.
    const user = await User.findOne({
      mobile: normalizedMobile,
    }).select("+password");

    // Use the same message for unknown mobile and incorrect password.
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid mobile number or password.",
      });
    }

    const isPasswordCorrect = await user.comparePassword(password);

    if (!isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid mobile number or password.",
      });
    }

    if (user.status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        message:
          "Your account is not active. Please contact the administrator.",
      });
    }

    const token = generateToken(user);

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        mobile: user.mobile,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Login failed.",
    });
  }
};

const getPasswordResetSecret = () => {
  const secret = process.env.PASSWORD_RESET_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error(
      "PASSWORD_RESET_SECRET must be configured with at least 32 characters."
    );
  }

  return secret;
};

const hashResetCode = (code) =>
  crypto
    .createHmac("sha256", getPasswordResetSecret())
    .update(code)
    .digest("hex");

const hashResetToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const safeHashMatch = (storedHash, submittedHash) => {
  if (
    typeof storedHash !== "string" ||
    typeof submittedHash !== "string"
  ) {
    return false;
  }

  const stored = Buffer.from(storedHash, "hex");
  const submitted = Buffer.from(submittedHash, "hex");

  return (
    stored.length === submitted.length &&
    stored.length > 0 &&
    crypto.timingSafeEqual(stored, submitted)
  );
};

const genericResetResponse = (res) =>
  res.status(200).json({
    success: true,
    message:
      "If an active customer account with a verified email exists for that mobile number, a password reset code has been sent.",
  });

// Request a password-reset OTP.

const isActiveDelivery = (challenge) =>
  !challenge.deliveryStatus || challenge.deliveryStatus === "ACTIVE";

const activeDeliveryFilter = {
  $or: [
    { deliveryStatus: "ACTIVE" },
    { deliveryStatus: { $exists: false } },
  ],
};

// Request a password-reset OTP.
export const forgotPassword = async (req, res) => {
  let reservation;

  try {
    const mobile =
      typeof req.body?.mobile === "string"
        ? req.body.mobile.trim()
        : "";

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return genericResetResponse(res);
    }

    const user = await User.findOne({
      mobile,
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
      email: { $exists: true, $ne: "" },
    }).select("_id email");

    if (!user) {
      return genericResetResponse(res);
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60_000);
    const cooldownCutoff = new Date(now.getTime() - 60_000);
    const deliveryAttemptId = crypto.randomUUID();
    const codeHash = hashResetCode(code);

    // Atomically reserve the cooldown and create a pending challenge.
    // The unique user index prevents simultaneous first-time upserts.
    try {
      reservation = await PasswordReset.findOneAndUpdate(
        {
          user: user._id,
          lastSentAt: { $lte: cooldownCutoff },
        },
        {
          $set: {
            codeHash,
            expiresAt,
            cleanupAt: expiresAt,
            attempts: 0,
            lastSentAt: now,
            deliveryStatus: "PENDING",
            deliveryAttemptId,
          },
          $unset: {
            resetTokenHash: 1,
            resetTokenExpiresAt: 1,
          },
          $setOnInsert: {
            user: user._id,
          },
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
          setDefaultsOnInsert: true,
        }
      );
    } catch (error) {
      // A duplicate-key error means another request already reserved
      // this user's cooldown.
      if (error.code === 11000) {
        return genericResetResponse(res);
      }

      throw error;
    }

    if (!reservation) {
      return genericResetResponse(res);
    }

    // Send only after the challenge has been reserved.
    try {
      await sendPasswordResetCode(user.email, code);
    } catch (deliveryError) {
      // Invalidate only this request's reservation.
      // Never invalidate a newer request's challenge.
      try {
        await PasswordReset.updateOne(
          {
            _id: reservation._id,
            deliveryAttemptId,
            deliveryStatus: "PENDING",
          },
          {
            $set: {
              deliveryStatus: "FAILED",
            },
            $unset: {
              deliveryAttemptId: 1,
            },
          }
        );
      } catch (cleanupError) {
        console.error(
          "Failed to invalidate undelivered OTP:",
          cleanupError.message
        );
      }

      console.error(
        "Password reset email delivery failed:",
        deliveryError.message
      );

      return genericResetResponse(res);
    }

    // Activate only if this reservation is still the current one.

    // Activate only if this reservation is still the current one.
    const activationFilter = {
      _id: reservation._id,
      deliveryAttemptId,
      deliveryStatus: "PENDING",
      codeHash,
    };

    const activationUpdate = {
      $set: {
        deliveryStatus: "ACTIVE",
      },
      $unset: {
        deliveryAttemptId: 1,
      },
    };

    let activated = false;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const result = await PasswordReset.updateOne(
          activationFilter,
          activationUpdate
        );

        if (result.matchedCount === 1) {
          activated = true;
          break;
        }

        // The previous database operation may have succeeded even
        // if its response was lost. Confirm the resulting state.
        const existingActivation = await PasswordReset.findOne({
          _id: reservation._id,
          codeHash,
          deliveryStatus: "ACTIVE",
        }).select("_id");

        if (existingActivation) {
          activated = true;
        }

        break;
      } catch (activationError) {
        console.error(
          `OTP activation attempt ${attempt} failed:`,
          activationError.message
        );

        if (attempt < 3) {
          await new Promise((resolve) =>
            setTimeout(resolve, attempt * 200)
          );
        }
      }
    }

    if (!activated) {
      console.error(
        "CRITICAL: Password reset email was delivered, but its OTP could not be activated. Customer may need to request another OTP."
      );
    }

    return genericResetResponse(res);
  } catch (error) {
    console.error("Forgot password error:", error.message);
    return genericResetResponse(res);
  }
};

// Verify the OTP and issue a short-lived reset token.
export const verifyResetOtp = async (req, res) => {
  try {
    const mobile =
      typeof req.body?.mobile === "string"
        ? req.body.mobile.trim()
        : "";

    const code =
      typeof req.body?.code === "string"
        ? req.body.code.trim()
        : "";

    if (
      !/^[6-9]\d{9}$/.test(mobile) ||
      !/^\d{6}$/.test(code)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset code.",
      });
    }

    const user = await User.findOne({
      mobile,
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    }).select("_id");

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset code.",
      });
    }

    const challenge = await PasswordReset.findOne({
      user: user._id,
    });

    const now = new Date();

    if (
      !challenge ||
      challenge.expiresAt <= now ||
      challenge.attempts >= 5 ||
      challenge.resetTokenHash ||
      !isActiveDelivery(challenge)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset code.",
      });
    }

    const submittedHash = hashResetCode(code);

    const challengeFilter = {
      _id: challenge._id,
      codeHash: challenge.codeHash,
      expiresAt: { $gt: now },
      attempts: { $lt: 5 },
      resetTokenHash: { $exists: false },
      ...activeDeliveryFilter,
    };

    if (!safeHashMatch(challenge.codeHash, submittedHash)) {
      // Increment only the exact OTP challenge that was checked.
      await PasswordReset.updateOne(
        challengeFilter,
        { $inc: { attempts: 1 } }
      );

      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset code.",
      });
    }

    const resetToken = crypto.randomBytes(32).toString("hex");

    const resetTokenExpiresAt = new Date(
      now.getTime() + 10 * 60_000
    );

    // The exact codeHash condition prevents a stale verification
    // from issuing a token for a replacement OTP.
    const updatedChallenge = await PasswordReset.findOneAndUpdate(
      {
        ...challengeFilter,
        codeHash: submittedHash,
      },
      {
        $set: {
          resetTokenHash: hashResetToken(resetToken),
          resetTokenExpiresAt,
          cleanupAt: resetTokenExpiresAt,
        },
      },
      { new: true }
    );

    if (!updatedChallenge) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset code.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Reset code verified. You can now set a new password.",
      resetToken,
      expiresIn: 600,
    });
  } catch (error) {
    console.error("Verify password reset OTP error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to verify reset code right now.",
    });
  }
};

// Set a new password using the one-time reset token.
export const resetPassword = async (req, res) => {
  let session;

  try {
    const mobile =
      typeof req.body?.mobile === "string"
        ? req.body.mobile.trim()
        : "";

    const resetToken =
      typeof req.body?.resetToken === "string"
        ? req.body.resetToken.trim()
        : "";

    const password = req.body?.password;
    const confirmPassword = req.body?.confirmPassword;

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return res.status(400).json({
        success: false,
        message: "Invalid password reset request.",
      });
    }

    if (!/^[a-f0-9]{64}$/i.test(resetToken)) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset session.",
      });
    }

if (
  typeof confirmPassword !== "string" ||
  !isValidPasswordLength(password)
) {
  return res.status(400).json({
    success: false,
    message: "Password must contain at least 8 characters and cannot exceed 72 UTF-8 bytes.",
  });
}

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match.",
      });
    }

    const submittedHash = hashResetToken(resetToken);

    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      const user = await User.findOne({
        mobile,
        role: "CUSTOMER",
        status: "ACTIVE",
        emailVerified: true,
      })
        .select("+password")
        .session(session);

      if (!user) {
        const error = new Error("Invalid or expired reset session.");
        error.statusCode = 400;
        throw error;
      }

      const now = new Date();

      const challenge = await PasswordReset.findOne({
        user: user._id,
      }).session(session);

      if (
        !challenge ||
        !challenge.resetTokenHash ||
        !challenge.resetTokenExpiresAt ||
        challenge.resetTokenExpiresAt <= now ||
        !safeHashMatch(challenge.resetTokenHash, submittedHash)
      ) {
        const error = new Error("Invalid or expired reset session.");
        error.statusCode = 400;
        throw error;
      }

      if (await user.comparePassword(password)) {
        const error = new Error(
          "Choose a password different from your current password."
        );
        error.statusCode = 400;
        throw error;
      }

      const consumed = await PasswordReset.findOneAndDelete({
        _id: challenge._id,
        user: user._id,
        resetTokenHash: submittedHash,
        resetTokenExpiresAt: { $gt: now },
      }).session(session);

      if (!consumed) {
        const error = new Error("Invalid or expired reset session.");
        error.statusCode = 400;
        throw error;
      }

      user.password = password;
      user.tokenVersion = (user.tokenVersion || 0) + 1;

      await user.save({ session });
    });

    return res.status(200).json({
      success: true,
      message:
        "Password reset successfully. Please log in with your new password.",
    });
  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Reset password error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to reset password right now.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};
