import mongoose from "mongoose";
import Notification from "../models/Notification.js";

const pagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
};

export const getMyNotifications = async (req, res) => {
  try {
    const { page, limit, skip } = pagination(req.query);
    const filter = { recipient: req.user._id, expiresAt: { $gt: new Date() } };
    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ ...filter, readAt: null }),
    ]);
    return res.status(200).json({
      success: true,
      data: {
        notifications, unreadCount,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      },
    });
  } catch (error) {
    console.error("Get notifications error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve notifications." });
  }
};

export const markNotificationRead = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.notificationId)) {
      return res.status(400).json({ success: false, message: "Invalid notification ID." });
    }
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.notificationId, recipient: req.user._id, expiresAt: { $gt: new Date() } },
      { $set: { readAt: new Date() } },
      { new: true, runValidators: true }
    );
    if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
    return res.status(200).json({
      success: true, message: "Notification marked as read.", data: { notification },
    });
  } catch (error) {
    console.error("Mark notification read error:", error);
    return res.status(500).json({ success: false, message: "Unable to update notification." });
  }
};

export const markAllNotificationsRead = async (req, res) => {
  try {
    const result = await Notification.updateMany(
      { recipient: req.user._id, readAt: null, expiresAt: { $gt: new Date() } },
      { $set: { readAt: new Date() } }
    );
    return res.status(200).json({
      success: true, message: "All notifications marked as read.",
      data: { modifiedCount: result.modifiedCount },
    });
  } catch (error) {
    console.error("Mark all notifications read error:", error);
    return res.status(500).json({ success: false, message: "Unable to update notifications." });
  }
};

export const deleteMyNotification = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.notificationId)) {
      return res.status(400).json({ success: false, message: "Invalid notification ID." });
    }
    const notification = await Notification.findOneAndDelete({
      _id: req.params.notificationId, recipient: req.user._id,
    });
    if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
    return res.status(200).json({ success: true, message: "Notification deleted." });
  } catch (error) {
    console.error("Delete notification error:", error);
    return res.status(500).json({ success: false, message: "Unable to delete notification." });
  }
};
