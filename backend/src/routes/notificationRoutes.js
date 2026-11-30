import express from "express";
import {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteMyNotification,
} from "../controllers/notificationController.js";
import { protect } from "../middleware/authMiddleware.js";
import pushRoutes from "./pushRoutes.js";

const router = express.Router();
router.use(protect);
router.use("/push", pushRoutes);
router.get("/", getMyNotifications);
router.patch("/read-all", markAllNotificationsRead);
router.patch("/:notificationId/read", markNotificationRead);
router.delete("/:notificationId", deleteMyNotification);

export default router;
