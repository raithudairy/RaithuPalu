import Notification from "../models/Notification.js";
import User from "../models/User.js";
import { sendPushToUser } from "./pushService.js";
import { sendNotificationEmail } from "./emailService.js";

const expiryDate = () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

export const createNotification = async ({
  recipient, recipientRole, type = "SYSTEM", title, message, metadata = {},
}) => {
  try {
    if (!recipient || !["ADMIN", "CUSTOMER"].includes(recipientRole)) return null;

    const notification = await Notification.create({
      recipient, recipientRole, type, title, message, metadata, expiresAt: expiryDate(),
    });

    // Push and email are best-effort and must not delay or fail the business response.
    void sendPushToUser(recipient, notification).catch((error) => {
      console.error("Push notification processing failed:", error.message);
    });

    if (recipientRole === "CUSTOMER") {
      void sendNotificationEmail(recipient, notification).catch((error) => {
        console.error("Notification email processing failed:", error.message);
      });
    }

    return notification;
  } catch (error) {
    // A notification failure must not undo a completed billing/payment/milk action.
    console.error("Notification creation failed:", error);
    return null;
  }
};

export const notifyCustomer = (customerId, payload) =>
  createNotification({ ...payload, recipient: customerId, recipientRole: "CUSTOMER" });

export const notifyAdmins = async (payload) => {
  try {
    const admins = await User.find({ role: "ADMIN", status: "ACTIVE" }).select("_id").lean();
    return await Promise.all(admins.map((admin) =>
      createNotification({ ...payload, recipient: admin._id, recipientRole: "ADMIN" })
    ));
  } catch (error) {
    console.error("Admin notification creation failed:", error);
    return [];
  }
};
