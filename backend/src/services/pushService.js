import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const webpush = require("web-push");
import PushSubscription from "../models/PushSubscription.js";

let vapidConfigured = false;

const configureVapid = () => {
  if (vapidConfigured) return true;

  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!publicKey || !privateKey || !subject) return false;

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
    return true;
  } catch (error) {
    console.error("VAPID configuration failed:", error.message);
    return false;
  }
};

export const getVapidPublicKey = () => process.env.VAPID_PUBLIC_KEY || "";

export const sendPushToUser = async (userId, notification) => {
  if (!configureVapid() || !userId || !notification) return;

  try {
    const subscriptions = await PushSubscription.find({ user: userId }).lean();
    if (!subscriptions.length) return;

    const payload = JSON.stringify({
      title: notification.title,
      body: notification.message,
      notificationId: String(notification._id),
      url: "/",
    });

    await Promise.all(subscriptions.map(async (saved) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: saved.endpoint,
            expirationTime: saved.expirationTime
              ? new Date(saved.expirationTime).getTime()
              : null,
            keys: saved.keys,
          },
          payload
        );
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: saved._id });
          return;
        }
        console.error("Push delivery failed:", error.statusCode || "", error.message);
      }
    }));
  } catch (error) {
    // Push delivery is best-effort and must never break the business operation.
    console.error("Push notification processing failed:", error.message);
  }
};
