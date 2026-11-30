
import express from "express";
import { getCustomerDashboardSummary } from "../controllers/dashboardController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, authorize("CUSTOMER"));

router.get("/", getCustomerDashboardSummary);

export default router;
