
import express from "express";
import {
  getCustomerCredit,
  applyCustomerCredit,
  getCustomerCreditTransactions,
} from "../controllers/creditController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/:customerId", getCustomerCredit);
router.get("/:customerId/transactions", getCustomerCreditTransactions);
router.post("/:customerId/apply", applyCustomerCredit);

export default router;
