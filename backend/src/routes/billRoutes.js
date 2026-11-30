
import express from "express";
import {
  generateMonthlyBill,
  getAllBills,
  getBillById,
} from "../controllers/billController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

import { downloadBillPdf } from "../controllers/pdfController.js";

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/", getAllBills);
router.get("/:billId/pdf", downloadBillPdf);
router.get("/:billId", getBillById);
router.post("/generate", generateMonthlyBill);

export default router;
