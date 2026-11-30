
import express from "express";
import { getAdminDashboardSummary } from "../controllers/dashboardController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/", getAdminDashboardSummary);

export default router;
