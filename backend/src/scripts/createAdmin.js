
import dotenv from "dotenv";
import mongoose from "mongoose";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import connectDB from "../config/db.js";
import User from "../models/User.js";

dotenv.config();

const rl = readline.createInterface({ input, output });

const isValidPasswordLength = (password) => {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    Buffer.byteLength(password, "utf8") <= 72
  );
};

const createAdmin = async () => {
  try {
    console.log("\n=== Raithu Palu Admin Setup ===\n");

    const fullName = (await rl.question("Admin full name: ")).trim();
    const mobile = (await rl.question("Admin mobile number: ")).trim();
    const password = await rl.question(
      "Admin password (8+ characters, maximum 72 UTF-8 bytes): "
    );

    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      throw new Error("Name must contain between 2 and 100 characters.");
    }

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      throw new Error("Enter a valid 10-digit Indian mobile number.");
    }

    if (!isValidPasswordLength(password)) {
      throw new Error(
        "Password must contain at least 8 characters and cannot exceed 72 UTF-8 bytes."
      );
    }

    await connectDB();

    const existingUser = await User.findOne({ mobile });

    if (existingUser) {
      if (existingUser.role === "ADMIN") {
        throw new Error(
          "An Admin account already exists with this mobile number."
        );
      }

      throw new Error(
        "This mobile number belongs to an existing customer. Choose a different Admin mobile number."
      );
    }

    const admin = await User.create({
      fullName,
      mobile,
      password,
      role: "ADMIN",
      status: "ACTIVE",
    });

    console.log("\nAdmin account created successfully.");
    console.log({
      id: admin._id.toString(),
      fullName: admin.fullName,
      mobile: admin.mobile,
      role: admin.role,
      status: admin.status,
    });
  } catch (error) {
    console.error("\nAdmin creation failed:", error.message);
    process.exitCode = 1;
  } finally {
    rl.close();

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

createAdmin();
