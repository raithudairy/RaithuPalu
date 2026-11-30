import express from "express";
import {
  getPushPublicKey,
  savePushSubscription,
  removePushSubscription,
} from "../controllers/pushController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/public-key", protect, getPushPublicKey);
router.post("/subscribe", protect, savePushSubscription);
router.delete("/subscribe", protect, removePushSubscription);

export default router;
