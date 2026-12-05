import mongoose from "mongoose";
import User from "../models/User.js";
import PushSubscription from "../models/PushSubscription.js";
import { sendPushToUser } from "../services/pushService.js";

try {
  await mongoose.connect(process.env.MONGODB_URI);

  const customer = await User.findOne({
    role: "CUSTOMER",
    status: "ACTIVE",
  }).select("_id fullName");

  if (!customer) {
    throw new Error("No active test customer found.");
  }

  const subscriptionCount = await PushSubscription.countDocuments({
    user: customer._id,
  });

  console.log("Test customer:", customer.fullName);
  console.log("Saved browser subscriptions:", subscriptionCount);

  if (subscriptionCount === 0) {
    throw new Error("No browser subscription found. Enable browser alerts again.");
  }

  await sendPushToUser(customer._id, {
    _id: new mongoose.Types.ObjectId(),
    title: "Raithu Palu Push Test",
    message: "Success! Browser push notifications are working.",
  });

  console.log("Push delivery attempt completed.");
  console.log("Check your browser notification area.");

} catch (error) {
  console.error("Push test failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
