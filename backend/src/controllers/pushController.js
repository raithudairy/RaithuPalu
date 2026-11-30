import PushSubscription from "../models/PushSubscription.js";
import { getVapidPublicKey } from "../services/pushService.js";

export const getPushPublicKey = async (req, res) => {
  const publicKey = getVapidPublicKey();
  if (!publicKey) {
    return res.status(503).json({
      success: false,
      message: "Browser push notifications are not configured on the server.",
    });
  }
  return res.status(200).json({ success: true, data: { publicKey } });
};

export const savePushSubscription = async (req, res) => {
  try {
    const subscription = req.body?.subscription;
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const auth = subscription?.keys?.auth;

    if (
      typeof endpoint !== "string" ||
      !endpoint.startsWith("https://") ||
      typeof p256dh !== "string" ||
      typeof auth !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid browser push subscription is required.",
      });
    }

    const expirationTime = subscription.expirationTime
      ? new Date(subscription.expirationTime)
      : null;

    if (expirationTime && Number.isNaN(expirationTime.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid subscription expiration time.",
      });
    }

    const saved = await PushSubscription.findOneAndUpdate(
      { endpoint },
      {
        $set: {
          user: req.user._id,
          endpoint,
          expirationTime,
          keys: { p256dh, auth },
          userAgent: String(req.get("user-agent") || "").slice(0, 500),
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );

    return res.status(200).json({
      success: true,
      message: "Browser push subscription saved.",
      data: { subscriptionId: saved._id },
    });
  } catch (error) {
    console.error("Save push subscription error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to save browser push subscription.",
    });
  }
};

export const removePushSubscription = async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
      return res.status(400).json({
        success: false,
        message: "A valid subscription endpoint is required.",
      });
    }

    await PushSubscription.deleteOne({ user: req.user._id, endpoint });
    return res.status(200).json({
      success: true,
      message: "Browser push subscription removed.",
    });
  } catch (error) {
    console.error("Remove push subscription error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to remove browser push subscription.",
    });
  }
};
