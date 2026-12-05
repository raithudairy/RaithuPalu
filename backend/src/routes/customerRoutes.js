
import express from "express";
import { protect, authorize } from "../middleware/authMiddleware.js";
import User from "../models/User.js";
import EmailVerification from "../models/EmailVerification.js";
import crypto from "node:crypto";
import { sendEmailVerificationCode } from "../services/emailService.js";
import { sendRegistrationConfirmationEmail } from "../services/emailService.js";

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const hashCode = (code) => crypto.createHash("sha256").update(code).digest("hex");

router.post("/email-verification/send", protect, authorize("CUSTOMER"), async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: "Please enter a valid email address." });
    }
    const customer = await User.findOne({ _id: req.user._id, role: "CUSTOMER", status: "ACTIVE" });
    if (!customer) return res.status(404).json({ success: false, message: "Customer account not found." });

    const owner = await User.findOne({ email, _id: { $ne: customer._id } }).select("_id").lean();
    if (owner) return res.status(409).json({ success: false, message: "This email address is already associated with another account." });

    const existing = await EmailVerification.findOne({ customer: customer._id });
    // Enforce resend cooldown per customer, not per target email.
    // Otherwise changing the email repeatedly could bypass the cooldown.
    if (existing && existing.lastSentAt && Date.now() - existing.lastSentAt.getTime() < 60000) {
      return res.status(429).json({ success: false, message: "Please wait 60 seconds before requesting another verification code." });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const now = new Date();
    await sendEmailVerificationCode(email, code);
    await EmailVerification.findOneAndUpdate(
      { customer: customer._id },
      { $set: { email, codeHash: hashCode(code), expiresAt: new Date(now.getTime() + 5 * 60 * 1000), attempts: 0, lastSentAt: now } },
      { upsert: true, new: true, runValidators: true }
    );
    return res.status(200).json({ success: true, message: "Verification code sent. It expires in 5 minutes." });
  } catch (error) {
    console.error("Send email verification code error:", error.message);
    return res.status(503).json({ success: false, message: "Unable to send verification code right now. Please try again later." });
  }
});

router.post("/email-verification/verify", protect, authorize("CUSTOMER"), async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: "Please enter a valid email address." });
    }
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ success: false, message: "Enter the six-digit verification code." });

    const challenge = await EmailVerification.findOne({ customer: req.user._id, email });
    if (!challenge) return res.status(400).json({ success: false, message: "Request a new verification code for this email address." });
    if (challenge.expiresAt <= new Date()) {
      await EmailVerification.deleteOne({ _id: challenge._id });
      return res.status(400).json({ success: false, message: "Verification code expired. Request a new code." });
    }
    if (challenge.attempts >= 5) {
      await EmailVerification.deleteOne({ _id: challenge._id });
      return res.status(429).json({ success: false, message: "Too many incorrect attempts. Request a new verification code." });
    }

    const expected = Buffer.from(challenge.codeHash, "hex");
    const submitted = Buffer.from(hashCode(code), "hex");
    const matches = expected.length === submitted.length && crypto.timingSafeEqual(expected, submitted);
    if (!matches) {
      challenge.attempts += 1;
      await challenge.save();
      return res.status(400).json({ success: false, message: "Incorrect verification code. Please try again." });
    }

    const customer = await User.findOne({ _id: req.user._id, role: "CUSTOMER", status: "ACTIVE" });
    if (!customer) return res.status(404).json({ success: false, message: "Customer account not found." });
    const duplicate = await User.findOne({ email, _id: { $ne: customer._id } }).select("_id").lean();
    if (duplicate) return res.status(409).json({ success: false, message: "This email address is already associated with another account." });

    customer.email = email;
customer.emailVerified = true;
await customer.save();
await EmailVerification.deleteOne({ _id: challenge._id });

// Send confirmation only after email verification succeeds.
// This is best-effort and must not invalidate verification.
await sendRegistrationConfirmationEmail(customer);
    return res.status(200).json({
      success: true,
      message: "Email address verified successfully.",
      user: { id: customer._id, fullName: customer.fullName, mobile: customer.mobile, email: customer.email, emailVerified: true, role: customer.role, status: customer.status, createdAt: customer.createdAt },
    });
  } catch (error) {
    console.error("Verify customer email error:", error);
    return res.status(500).json({ success: false, message: "Unable to verify email address." });
  }
});


// Customer-only protected endpoint
router.put("/profile", protect, authorize("CUSTOMER"), async (req, res) => {
  try {
    const { fullName, email } = req.body || {};

    if (typeof fullName !== "string" || fullName.trim().length < 2 || fullName.trim().length > 100) {
      return res.status(400).json({ success: false, message: "Full name must contain 2 to 100 characters." });
    }

    if (email !== undefined && (typeof email !== "string" || email.trim().toLowerCase() !== (req.user.email || ""))) {
      return res.status(400).json({ success: false, message: "Email addresses must be added or changed using email verification." });
    }

    const customer = await User.findOne({ _id: req.user._id, role: "CUSTOMER", status: "ACTIVE" });
    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer account not found." });
    }

    customer.fullName = fullName.trim();
    await customer.save();

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      user: {
        id: customer._id,
        fullName: customer.fullName,
        mobile: customer.mobile,
        email: customer.email || "",
        emailVerified: customer.emailVerified === true,
        role: customer.role,
        status: customer.status,
        createdAt: customer.createdAt,
      },
    });
  } catch (error) {
    console.error("Customer profile update error:", error);
    return res.status(500).json({ success: false, message: "Unable to update your profile." });
  }
});

router.get("/me", protect, authorize("CUSTOMER"), (req, res) => {
  res.status(200).json({
    success: true,
    message: "Customer access verified.",
    user: {
      id: req.user._id,
      fullName: req.user.fullName,
      mobile: req.user.mobile,
      email: req.user.email || "",
      emailVerified: req.user.emailVerified === true,
      role: req.user.role,
      status: req.user.status,
      createdAt: req.user.createdAt,
    },
  });
});

export default router;
