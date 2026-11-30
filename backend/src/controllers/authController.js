import mongoose from "mongoose";
import User from "../models/User.js";
import CustomerAccount from "../models/CustomerAccount.js";
import jwt from "jsonwebtoken";

// Generate JWT token
const generateToken = (user) => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is missing from environment variables");
  }

  return jwt.sign(
    {
      userId: user._id,
      role: user.role,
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

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters.",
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