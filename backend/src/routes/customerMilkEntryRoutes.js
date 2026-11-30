import express from "express";
import { getMyMilkEntries } from "../controllers/customerMilkEntryController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, authorize("CUSTOMER"));
router.get("/", getMyMilkEntries);

export default router;
