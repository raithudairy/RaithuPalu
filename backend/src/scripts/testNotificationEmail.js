
import mongoose from "mongoose";
import User from "../models/User.js";
import { notifyCustomer } from "../services/notificationService.js";
import { sendPushToUser } from "../services/pushService.js";
import { sendNotificationEmail } from "../services/emailService.js";

try {
  await mongoose.connect(process.env.MONGODB_URI);

  const customer = await User.findOne({
  role: "CUSTOMER",
  status: "ACTIVE",
  emailVerified: true,
  email: { $exists: true, $nin: ["", null] },
}).select("_id fullName email emailVerified");

  if (!customer) {
    throw new Error("No active customer with email found.");
  }

  console.log("Testing customer:", customer.fullName);

  const notification = await notifyCustomer(customer._id, {
    type: "BILL_GENERATED",
    title: "Email and push test",
    message: "This is a test notification from Raithu Palu.",
    metadata: { test: true },
  });

  if (!notification) {
    throw new Error("Notification creation failed.");
  }

  // Wait for both background operations before closing MongoDB.
  await Promise.allSettled([
    sendPushToUser(customer._id, notification),
    sendNotificationEmail(customer._id, notification),
  ]);

  console.log("Notification test completed.");
  console.log("Check your email and browser notifications.");
} catch (error) {
  console.error("Test failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
