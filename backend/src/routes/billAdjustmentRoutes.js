
import express from "express";
import {
  createBillAdjustment,
  getBillAdjustments,
  applyBillAdjustment,
  cancelBillAdjustment,
} from "../controllers/billAdjustmentController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/", getBillAdjustments);
router.post("/", createBillAdjustment);
router.post("/:adjustmentId/apply", applyBillAdjustment);
router.patch("/:adjustmentId/cancel", cancelBillAdjustment);

export default router;
