
import express from "express";

import {
  createMilkEntry,
  getMilkEntries,
  getDailyMilkSummary,
  updateMilkEntry,
  deleteMilkEntry,
} from "../controllers/milkEntryController.js";

import {
  protect,
  authorize,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/daily-summary", getDailyMilkSummary);
router.get("/", getMilkEntries);
router.post("/", createMilkEntry);
router.patch("/:entryId", updateMilkEntry);
router.delete("/:entryId", deleteMilkEntry);

export default router;
