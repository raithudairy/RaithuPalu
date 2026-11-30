
import express from "express";
import {
  getMyCredit,
  getMyCreditTransactions,
} from "../controllers/creditController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, authorize("CUSTOMER"));

router.get("/", getMyCredit);
router.get("/transactions", getMyCreditTransactions);

export default router;
